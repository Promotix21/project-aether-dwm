// Answers stay in the secret store behind one-use refs; orchestration records only request status.
// A `file` request instead moves its value to an owner-only file for the agent's own shell.
// Values are plain files readable by this OS user, not encrypted, and expire after the card's TTL.
// A secret the user pasted in chat goes straight to such a file, with no card.
import {
  CommandId,
  SecretRef,
  SecretRequestError,
  type OrchestrationV2TurnItem,
  type ProjectId,
  type SecretReference,
  type SecretRequestAnswerInput,
  type ThreadId,
} from "@t3tools/contracts";
import * as SecretResolver from "@t3tools/secret-provider-core/server/SecretResolver";

import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Mac from "effect/crypto/Mac";
import * as Effect from "effect/Effect";
import * as Hex from "effect/encoding/Hex";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as Metrics from "../observability/Metrics.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import { pruneSecretLiterals, registerSecretLiteral } from "./secretLiterals.ts";

const SECRET_REF_PREFIX = "secret-ref:";
const storeName = (ref: SecretRef) => `secret-request-${ref.slice(SECRET_REF_PREFIX.length)}`;
const REF_PATTERN = /^secret-ref:[0-9a-f]{32}$/;
/** What entries and files saved before per-card expiry were promised. */
const LEGACY_TTL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_TTL_MS = 4 * 60 * 60 * 1000;
const MAX_TTL_MS = LEGACY_TTL_MS;
const PARTIAL_FILE_TTL_MS = 60 * 60 * 1000;
const RUN_DIR_PREFIX = "run-";
const ttlMsFor = (minutes: number | undefined) =>
  Math.min(minutes === undefined ? DEFAULT_TTL_MS : minutes * 60_000, MAX_TTL_MS);
const STORE_NAME_PATTERN = /^(secret-request-[0-9a-f]{32})\.bin$/;
const FILE_NAME_PATTERN = /^[0-9a-f]{32}(\.partial)?$/;

// Entries saved before per-card expiry lack the optional keys and keep the 24-hour limit.
const StoredSecret = Schema.fromJsonString(
  Schema.Struct({
    projectId: Schema.String,
    value: Schema.String,
    savedAt: Schema.Number,
    expiresAt: Schema.optionalKey(Schema.Number),
    threadId: Schema.optionalKey(Schema.String),
    runId: Schema.optionalKey(Schema.String),
    runScoped: Schema.optionalKey(Schema.Boolean),
  }),
);
const expiryOf = (stored: { readonly savedAt: number; readonly expiresAt?: number | undefined }) =>
  stored.expiresAt ?? stored.savedAt + LEGACY_TTL_MS;
const encodeStored = Schema.encodeEffect(StoredSecret);
const decodeStored = Schema.decodeUnknownOption(StoredSecret);

type SecretRequestItem = Extract<OrchestrationV2TurnItem, { readonly type: "secret_request" }>;
/** `undefined` names the value of a request without fields. */
type FieldName = string | undefined;
const fieldNames = (item: SecretRequestItem): ReadonlyArray<FieldName> =>
  item.fields?.map((field) => field.name) ?? [undefined];

/** The answer's value per field, or undefined when it does not answer exactly those fields. */
function answerValues(
  item: SecretRequestItem,
  answer: Exclude<SecretRequestAnswerInput["answer"], { readonly type: "decline" | "revoke" }>,
): ReadonlyArray<readonly [FieldName, string]> | undefined {
  if (item.fields === undefined)
    return "secret" in answer ? [[undefined, answer.secret]] : undefined;
  if (!("values" in answer)) return undefined;
  const { values } = answer;
  if (Object.keys(values).length !== item.fields.length) return undefined;
  const entries: Array<readonly [string, string]> = [];
  for (const field of item.fields) {
    const value = Object.hasOwn(values, field.name) ? values[field.name] : undefined;
    if (value === undefined) return undefined;
    entries.push([field.name, value]);
  }
  return entries;
}

export class SecretRequests extends Context.Service<
  SecretRequests,
  {
    readonly answer: (input: SecretRequestAnswerInput) => Effect.Effect<void, SecretRequestError>;
    readonly savedRef: (input: {
      readonly threadId: ThreadId;
      readonly turnItemId: string;
    }) => Effect.Effect<Option.Option<SecretRef>>;
    readonly consume: (input: {
      readonly ref: SecretRef;
      readonly projectId: ProjectId;
    }) => Effect.Effect<string, SecretRequestError>;
    /** Moves a saved `file` request's values to owner-only files, one per field. */
    readonly saveToFile: (input: {
      readonly threadId: ThreadId;
      readonly turnItemId: string;
    }) => Effect.Effect<
      { readonly file: string } | { readonly files: { readonly [name: string]: string } },
      SecretRequestError
    >;
    /** Removes expired values and those of deleted threads and ended run-scoped requests. */
    readonly sweep: Effect.Effect<void>;
    /** Writes a secret the user pasted in chat to an owner-only file and returns its path. */
    readonly savePasted: (input: {
      readonly threadId: ThreadId;
      /** The provider session's namespace, so two sessions' keys never share a file. */
      readonly requestNamespace: string;
      readonly requestKey: string;
      readonly value: string;
      readonly runId?: string;
      readonly ttlMinutes?: number;
      readonly lifetime?: "run";
    }) => Effect.Effect<string, SecretRequestError>;
  }
>()("t3/secrets/SecretRequests") {}

const make = Effect.gen(function* () {
  const store = yield* ServerSecretStore.ServerSecretStore;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const threadManagement = yield* ThreadManagementService.ThreadManagementService;
  const resolver = yield* SecretResolver.SecretResolver;
  // Beside the store's own files so the same owner-only directory and cleanup rules apply.
  const filesDir = store.directory === undefined ? undefined : path.join(store.directory, "files");
  const dirName = (id: string) => encodeURIComponent(id).replace(/^\./, "%2E");
  // Files sit under their thread, and a run-scoped file under its run, so ending either removes
  // one directory without reading any file.
  const locateFile = (
    root: string,
    threadId: string,
    ref: SecretRef,
    runId: string | undefined,
  ) => {
    const threadPath = path.join(root, dirName(threadId));
    const dir =
      runId === undefined
        ? threadPath
        : path.join(threadPath, `${RUN_DIR_PREFIX}${dirName(runId)}`);
    return {
      chain: runId === undefined ? [root, threadPath] : [root, threadPath, dir],
      file: path.join(dir, ref.slice(SECRET_REF_PREFIX.length)),
    };
  };

  const mac = yield* Mac.Mac;
  // Keyed by the salt's hex text, as refs saved by earlier versions were.
  const refKey = yield* Mac.key(
    Mac.hmacSha256,
    new TextEncoder().encode(
      Hex.encode(yield* store.getOrCreateRandom("secret-request-salt", 32).pipe(Effect.orDie)),
    ),
  ).pipe(Effect.orDie);
  const refFor = (threadId: ThreadId, turnItemId: string, field?: string) =>
    mac
      .sign(
        refKey,
        new TextEncoder().encode(
          field === undefined
            ? `${threadId}\u0000${turnItemId}`
            : `${threadId}\u0000${turnItemId}\u0000${field}`,
        ),
      )
      .pipe(
        Effect.orDie,
        Effect.map((tag) => SecretRef.make(`${SECRET_REF_PREFIX}${Hex.encode(tag).slice(0, 32)}`)),
      );
  const removeAnswered = (threadId: ThreadId, item: SecretRequestItem) =>
    Effect.forEach(fieldNames(item), (field) =>
      refFor(threadId, item.id, field).pipe(Effect.flatMap((ref) => removeLogged(storeName(ref)))),
    );

  const removeCardFiles = (threadId: ThreadId, item: SecretRequestItem) =>
    filesDir === undefined
      ? Effect.void
      : Effect.forEach(fieldNames(item), (field) =>
          refFor(threadId, item.id, field).pipe(
            Effect.flatMap((ref) =>
              Effect.forEach(
                [
                  locateFile(filesDir, threadId, ref, undefined).file,
                  ...(item.runId === null
                    ? []
                    : [locateFile(filesDir, threadId, ref, item.runId).file]),
                  path.join(filesDir, ref.slice(SECRET_REF_PREFIX.length)),
                ],
                (file) =>
                  fileSystem.remove(file, { force: true }).pipe(
                    Effect.catch((error) =>
                      Effect.logWarning("Could not delete a secret request file", {
                        errorTag: error._tag,
                      }),
                    ),
                  ),
              ),
            ),
          ),
        );

  const readReference = Effect.fn("SecretRequests.readReference")(function* (
    reference: SecretReference,
  ) {
    // The resolver keeps failed reads for the server's life; a retry after unlocking must re-read.
    yield* resolver.invalidate([reference]);
    const [value] = yield* resolver.read([reference]);
    if (value === undefined || value.trim() === "") {
      return yield* new SecretRequestError({
        reason: "reference_unreadable",
        provider: yield* resolver.label(reference.provider),
      });
    }
    return value;
  });

  // Values go first: a failed card update must never leave a revoked secret behind.
  const revokeSaved = Effect.fn("SecretRequests.revokeSaved")(function* (
    threadId: ThreadId,
    item: SecretRequestItem,
    runId: NonNullable<SecretRequestItem["runId"]>,
    nodeId: NonNullable<SecretRequestItem["nodeId"]>,
  ) {
    if (item.revoked === true) return;
    if (item.secretStatus !== "saved") {
      return yield* new SecretRequestError({ reason: "not_revocable" });
    }
    yield* removeAnswered(threadId, item);
    yield* removeCardFiles(threadId, item);
    yield* threadManagement
      .dispatch({
        type: "secret_request.record",
        commandId: CommandId.make(`secret-request:${item.id}:revoked`),
        threadId,
        runId,
        nodeId,
        turnItemId: item.id,
        label: item.label,
        reason: item.reason,
        ...(item.url === undefined ? {} : { url: item.url }),
        ...(item.placeholder === undefined ? {} : { placeholder: item.placeholder }),
        ...(item.delivery === undefined ? {} : { delivery: item.delivery }),
        ...(item.fields === undefined ? {} : { fields: item.fields }),
        ...(item.lifetime === undefined ? {} : { lifetime: item.lifetime }),
        ...(item.ttlMinutes === undefined ? {} : { ttlMinutes: item.ttlMinutes }),
        secretStatus: "saved",
        revoked: true,
      })
      .pipe(Effect.mapError((cause) => new SecretRequestError({ reason: "record_failed", cause })));
  });

  // One answer at a time: fields are stored one by one, so two racing answers could otherwise
  // each keep some of their values on one card.
  const answerLock = yield* Semaphore.make(1);
  const answer: SecretRequests["Service"]["answer"] = Effect.fn("SecretRequests.answer")(function* (
    input,
  ) {
    yield* Effect.annotateCurrentSpan({
      "orchestration_v2.thread_id": input.threadId,
      "secret_request.answer": input.answer.type,
    });
    const records = yield* threadManagement
      .getThreadRecords(input.threadId, ["runs", "turnItems"], {
        turnItemTypes: ["secret_request"],
        messageRoles: [],
      })
      .pipe(Effect.mapError((cause) => new SecretRequestError({ reason: "load_failed", cause })));
    const item = records.turnItems.find((candidate) => candidate.id === input.turnItemId);
    if (item?.type !== "secret_request" || item.runId === null || item.nodeId === null) {
      return yield* new SecretRequestError({ reason: "not_found" });
    }
    if (input.answer.type === "revoke") {
      return yield* revokeSaved(input.threadId, item, item.runId, item.nodeId);
    }
    if (item.secretStatus !== "pending") {
      return yield* new SecretRequestError({ reason: "already_answered" });
    }
    const run = records.runs.find((candidate) => candidate.id === item.runId);
    if (run === undefined || ThreadManagementService.isTerminalRunStatus(run.status)) {
      return yield* new SecretRequestError({ reason: "agent_stopped" });
    }
    // Create before recording so racing answers cannot overwrite values or show saved before storage.
    // Existing values on pending cards finish earlier saves whose recording failed.
    const values =
      input.answer.type === "decline"
        ? undefined
        : input.answer.type === "reference" && item.fields === undefined
          ? [[undefined, yield* readReference(input.answer.reference)] as const]
          : (answerValues(item, input.answer) ??
            (yield* new SecretRequestError({ reason: "fields_mismatch" })));
    if (values !== undefined) {
      const savedAt = yield* Clock.currentTimeMillis;
      // Cleared when interrupted too, or a retry would keep these values beside its own.
      yield* Effect.forEach(values, ([field, value]) =>
        Effect.gen(function* () {
          const expiresAt = savedAt + ttlMsFor(item.ttlMinutes);
          const encoded = yield* encodeStored({
            projectId: records.thread.projectId,
            value,
            savedAt,
            expiresAt,
            threadId: input.threadId,
            ...(item.runId === null ? {} : { runId: item.runId }),
            ...(item.lifetime === "run" ? { runScoped: true } : {}),
          }).pipe(Effect.orDie);
          registerSecretLiteral(
            `${input.threadId}\u0000${item.id}\u0000${field ?? ""}`,
            value,
            expiresAt,
            savedAt,
          );
          yield* store
            .create(
              storeName(yield* refFor(input.threadId, item.id, field)),
              new TextEncoder().encode(encoded),
            )
            .pipe(
              Effect.catchIf(ServerSecretStore.isSecretAlreadyExistsError, () => Effect.void),
              Effect.mapError(
                (error) => new SecretRequestError({ reason: "store_failed", cause: error }),
              ),
            );
        }),
      ).pipe(Effect.onError(() => removeAnswered(input.threadId, item)));
    }
    const secretStatus = values === undefined ? "declined" : "saved";
    yield* threadManagement
      .dispatch({
        type: "secret_request.record",
        commandId: CommandId.make(`secret-request:${item.id}:${secretStatus}`),
        threadId: input.threadId,
        runId: item.runId,
        nodeId: item.nodeId,
        turnItemId: item.id,
        label: item.label,
        reason: item.reason,
        ...(item.url === undefined ? {} : { url: item.url }),
        ...(item.placeholder === undefined ? {} : { placeholder: item.placeholder }),
        ...(item.delivery === undefined ? {} : { delivery: item.delivery }),
        ...(item.fields === undefined ? {} : { fields: item.fields }),
        ...(item.lifetime === undefined ? {} : { lifetime: item.lifetime }),
        ...(item.ttlMinutes === undefined ? {} : { ttlMinutes: item.ttlMinutes }),
        secretStatus,
      })
      .pipe(
        Effect.mapError((cause) => new SecretRequestError({ reason: "record_failed", cause })),
        // Clear failed saves so the pending card can be answered again.
        Effect.tapError(() =>
          values !== undefined ? removeAnswered(input.threadId, item) : Effect.void,
        ),
      );
    if (values === undefined) return;
    // The wait may have closed the card; delete unrecorded answers because no one receives their refs.
    const recorded = yield* threadManagement
      .getThreadRecords(input.threadId, ["turnItems"], {
        turnItemTypes: ["secret_request"],
        messageRoles: [],
      })
      .pipe(Effect.mapError((cause) => new SecretRequestError({ reason: "record_failed", cause })));
    const card = recorded.turnItems.find((candidate) => candidate.id === item.id);
    if (card?.type === "secret_request" && card.secretStatus !== "saved") {
      yield* removeAnswered(input.threadId, item);
      return yield* new SecretRequestError({ reason: "agent_stopped" });
    }
  }, answerLock.withPermits(1));

  const savedRef: SecretRequests["Service"]["savedRef"] = Effect.fn("SecretRequests.savedRef")(
    function* (input) {
      const ref = yield* refFor(input.threadId, input.turnItemId);
      const stored = yield* store.get(storeName(ref)).pipe(Effect.orElseSucceed(Option.none));
      return Option.map(stored, () => ref);
    },
  );

  const removeLogged = (name: string) =>
    store.remove(name).pipe(
      Effect.as(true),
      Effect.catch((error) =>
        Effect.logWarning("Could not delete a secret request value", {
          errorTag: error._tag,
        }).pipe(Effect.as(false)),
      ),
    );

  // Serialize get/remove so concurrent consumers cannot read the same one-use ref.
  const consumeLock = yield* Semaphore.make(1);
  const consume: SecretRequests["Service"]["consume"] = (input) =>
    consumeRef(input).pipe(
      consumeLock.withPermits(1),
      Effect.tap(() => Metrics.increment(Metrics.secretRefsConsumedTotal, { result: "used" })),
      Effect.tapError(() =>
        Metrics.increment(Metrics.secretRefsConsumedTotal, { result: "rejected" }),
      ),
      Effect.withSpan("SecretRequests.consume"),
    );

  /** A live ref's stored record, left in the store. */
  const readStored = Effect.fn("SecretRequests.readStored")(function* (input: {
    readonly ref: SecretRef;
    readonly projectId: ProjectId;
  }) {
    if (!REF_PATTERN.test(input.ref))
      return yield* new SecretRequestError({ reason: "invalid_ref" });
    const stored = yield* store
      .get(storeName(input.ref))
      .pipe(Effect.mapError((cause) => new SecretRequestError({ reason: "read_failed", cause })));
    const decoded = Option.flatMap(stored, (bytes) =>
      decodeStored(new TextDecoder().decode(bytes)),
    );
    if (Option.isNone(decoded) || decoded.value.projectId !== input.projectId) {
      return yield* new SecretRequestError({ reason: "ref_unavailable" });
    }
    if ((yield* Clock.currentTimeMillis) > expiryOf(decoded.value)) {
      yield* removeLogged(storeName(input.ref));
      return yield* new SecretRequestError({ reason: "ref_expired" });
    }
    return decoded.value;
  });
  const readRef = (input: { readonly ref: SecretRef; readonly projectId: ProjectId }) =>
    readStored(input).pipe(Effect.map((stored) => stored.value));

  const consumeRef = Effect.fn("SecretRequests.consumeRef")(function* (input: {
    readonly ref: SecretRef;
    readonly projectId: ProjectId;
  }) {
    const value = yield* readRef(input);
    // One use: the value moves into whatever consumed it. If it cannot be
    // deleted, it is not handed out, so a ref is never used twice.
    if (!(yield* removeLogged(storeName(input.ref)))) {
      return yield* new SecretRequestError({ reason: "consume_failed" });
    }
    return value;
  });

  // The file's mtime holds its expiry, set before the rename so no file is ever visible without it.
  const writeSecretFile = (
    chain: ReadonlyArray<string>,
    file: string,
    value: string,
    expiresAt: number,
  ) => {
    const partial = `${file}.partial`;
    return Effect.forEach(chain, (dir) =>
      fileSystem
        .makeDirectory(dir, { recursive: true, mode: 0o700 })
        .pipe(Effect.andThen(fileSystem.chmod(dir, 0o700))),
    ).pipe(
      Effect.andThen(fileSystem.remove(partial, { force: true })),
      // `wx` never follows or replaces an existing path.
      Effect.andThen(
        fileSystem.writeFile(partial, new TextEncoder().encode(value), {
          flag: "wx",
          mode: 0o600,
        }),
      ),
      Effect.andThen(
        fileSystem.utimes(
          partial,
          DateTime.toDateUtc(DateTime.makeUnsafe(expiresAt)),
          DateTime.toDateUtc(DateTime.makeUnsafe(expiresAt)),
        ),
      ),
      Effect.andThen(fileSystem.rename(partial, file)),
      Effect.mapError((cause) => new SecretRequestError({ reason: "store_failed", cause })),
    );
  };

  const saveToFile: SecretRequests["Service"]["saveToFile"] = Effect.fn(
    "SecretRequests.saveToFile",
  )(function* (input) {
    const records = yield* threadManagement
      .getThreadRecords(input.threadId, ["turnItems"], {
        turnItemTypes: ["secret_request"],
        messageRoles: [],
      })
      .pipe(Effect.mapError((cause) => new SecretRequestError({ reason: "load_failed", cause })));
    const item = records.turnItems.find((candidate) => candidate.id === input.turnItemId);
    // Only a card that told the user the agent's commands can read the value may write it out.
    if (
      item?.type !== "secret_request" ||
      item.secretStatus !== "saved" ||
      item.delivery !== "file"
    ) {
      return yield* new SecretRequestError({ reason: "not_a_file_request" });
    }
    if (filesDir === undefined) return yield* new SecretRequestError({ reason: "store_failed" });
    const projectId = records.thread.projectId;
    const deliver = Effect.fn("SecretRequests.deliverFile")(function* (field: FieldName) {
      const ref = yield* refFor(input.threadId, item.id, field);
      const { chain, file } = locateFile(
        filesDir,
        input.threadId,
        ref,
        item.lifetime === "run" && item.runId !== null ? item.runId : undefined,
      );
      // One use: the file counts as delivered only once the stored copy is gone. A retry with the
      // same clientRequestId gets the file the first call wrote and finishes that removal.
      const removeStored = removeLogged(storeName(ref)).pipe(
        Effect.flatMap((removed) =>
          removed ? Effect.succeed(file) : new SecretRequestError({ reason: "consume_failed" }),
        ),
      );
      if (yield* fileSystem.exists(file).pipe(Effect.orElseSucceed(() => false))) {
        return yield* removeStored;
      }
      // The stored value goes only after the file is complete, so a failed write can retry.
      const stored = yield* readStored({ ref, projectId });
      yield* writeSecretFile(chain, file, stored.value, expiryOf(stored));
      return yield* removeStored;
    });
    const { fields } = item;
    return yield* Effect.gen(function* () {
      if (fields === undefined) return { file: yield* deliver(undefined) };
      const files: Record<string, string> = {};
      for (const field of fields) files[field.name] = yield* deliver(field.name);
      return { files };
    }).pipe(consumeLock.withPermits(1));
  });

  const savePasted: SecretRequests["Service"]["savePasted"] = Effect.fn(
    "SecretRequests.savePasted",
  )(function* (input) {
    if (filesDir === undefined) return yield* new SecretRequestError({ reason: "store_failed" });
    const ref = yield* refFor(
      input.threadId,
      `pasted\u0000${input.requestNamespace}\u0000${input.requestKey}`,
    );
    const { chain, file } = locateFile(
      filesDir,
      input.threadId,
      ref,
      input.lifetime === "run" ? input.runId : undefined,
    );
    // A retry with the same clientRequestId gets the file the first call wrote, unchanged, so a
    // command already holding that path never reads another value.
    return yield* Effect.gen(function* () {
      if (yield* fileSystem.exists(file).pipe(Effect.orElseSucceed(() => false))) return file;
      const now = yield* Clock.currentTimeMillis;
      const expiresAt = now + ttlMsFor(input.ttlMinutes);
      yield* writeSecretFile(chain, file, input.value, expiresAt);
      registerSecretLiteral(
        `${input.threadId}\u0000${input.requestKey}`,
        input.value,
        expiresAt,
        now,
      );
      return file;
    }).pipe(consumeLock.withPermits(1));
  });

  const sweepExpired = Effect.gen(function* () {
    if (store.directory === undefined) return;
    const now = yield* Clock.currentTimeMillis;
    pruneSecretLiterals(now);
    const names = (yield* fileSystem.readDirectory(store.directory)).flatMap((file) => {
      const match = STORE_NAME_PATTERN.exec(file);
      return match?.[1] === undefined ? [] : [match[1]];
    });
    let removed = 0;
    for (const name of names) {
      const stored = yield* store.get(name).pipe(Effect.orElseSucceed(Option.none));
      const decoded = Option.flatMap(stored, (bytes) =>
        decodeStored(new TextDecoder().decode(bytes)),
      );
      if (Option.isSome(decoded) && now <= expiryOf(decoded.value)) continue;
      if (yield* removeLogged(name)) removed += 1;
    }
    yield* Effect.annotateCurrentSpan({ "secret_request.expired_removed": removed });
  }).pipe(
    Effect.catchCause((cause) => Effect.logWarning("Could not sweep expired secret refs", cause)),
    Effect.withSpan("SecretRequests.sweepExpired"),
  );

  const isDirectory = (target: string) =>
    fileSystem.stat(target).pipe(
      Effect.map((info) => info.type === "Directory"),
      Effect.orElseSucceed(() => false),
    );

  // Loose files are the pre-expiry layout, expiring a day after they were written. Files in a
  // thread or run directory carry their expiry as mtime, and abandoned partial writes expire sooner.
  const sweepDirectory: (
    dir: string,
    now: number,
    topLevel: boolean,
  ) => Effect.Effect<number, PlatformError.PlatformError> = Effect.fn(
    "SecretRequests.sweepDirectory",
  )(function* (dir: string, now: number, topLevel: boolean) {
    let removed = 0;
    for (const name of yield* fileSystem.readDirectory(dir)) {
      const target = path.join(dir, name);
      if (yield* isDirectory(target)) {
        if (topLevel || name.startsWith(RUN_DIR_PREFIX)) {
          removed += yield* sweepDirectory(target, now, false);
          const left = yield* fileSystem
            .readDirectory(target)
            .pipe(Effect.orElseSucceed(() => [name]));
          if (left.length === 0) yield* fileSystem.remove(target, { force: true });
        }
        continue;
      }
      if (!FILE_NAME_PATTERN.test(name)) continue;
      const { mtime } = yield* fileSystem.stat(target);
      const modified = Option.match(mtime, {
        onNone: () => now,
        onSome: (time) => time.getTime(),
      });
      const expired = topLevel
        ? now - modified > LEGACY_TTL_MS
        : name.endsWith(".partial")
          ? now - modified > PARTIAL_FILE_TTL_MS
          : now > modified;
      if (!expired) continue;
      yield* fileSystem.remove(target, { force: true });
      removed += 1;
    }
    return removed;
  });

  const sweepExpiredFiles = Effect.gen(function* () {
    if (filesDir === undefined || !(yield* fileSystem.exists(filesDir))) return;
    const removed = yield* sweepDirectory(filesDir, yield* Clock.currentTimeMillis, true);
    yield* Effect.annotateCurrentSpan({ "secret_request.expired_files_removed": removed });
  }).pipe(
    Effect.catchCause((cause) => Effect.logWarning("Could not sweep expired secret files", cause)),
    Effect.withSpan("SecretRequests.sweepExpiredFiles"),
  );

  type Liveness =
    | { readonly kind: "gone" }
    | { readonly kind: "unknown" }
    | { readonly kind: "live"; readonly liveRuns: ReadonlySet<string> };

  // Reads only the thread's runs. A failed read says nothing, so it deletes nothing.
  const livenessOf = (threadId: string): Effect.Effect<Liveness> =>
    threadManagement
      .getThreadRecords(threadId as ThreadId, ["runs"], { turnItemTypes: [], messageRoles: [] })
      .pipe(
        Effect.map((records): Liveness =>
          records.thread.deletedAt != null
            ? { kind: "gone" }
            : {
                kind: "live",
                liveRuns: new Set(
                  records.runs
                    .filter((run) => !ThreadManagementService.isTerminalRunStatus(run.status))
                    .map((run) => run.id),
                ),
              },
        ),
        Effect.catch((error) =>
          Effect.succeed<Liveness>(
            /NotFound/.test(String((error as { readonly _tag?: unknown })._tag))
              ? { kind: "gone" }
              : { kind: "unknown" },
          ),
        ),
      );

  // A deleted thread or a finished run takes its run-scoped values with it. Other threads, and a
  // thread's later turns, are untouched.
  const sweepEnded = Effect.gen(function* () {
    const seen = new Map<string, Liveness>();
    const liveness = Effect.fn("SecretRequests.liveness")(function* (threadId: string) {
      const known = seen.get(threadId);
      if (known !== undefined) return known;
      const loaded = yield* livenessOf(threadId);
      seen.set(threadId, loaded);
      return loaded;
    });
    let removed = 0;
    if (store.directory !== undefined) {
      for (const file of yield* fileSystem.readDirectory(store.directory)) {
        const match = STORE_NAME_PATTERN.exec(file);
        const name = match?.[1];
        if (name === undefined) continue;
        const stored = yield* store.get(name).pipe(Effect.orElseSucceed(Option.none));
        const decoded = Option.flatMap(stored, (bytes) =>
          decodeStored(new TextDecoder().decode(bytes)),
        );
        if (Option.isNone(decoded) || decoded.value.threadId === undefined) continue;
        const state = yield* liveness(decoded.value.threadId);
        const { runId, runScoped } = decoded.value;
        const ended =
          state.kind === "gone" ||
          (state.kind === "live" &&
            runScoped === true &&
            runId !== undefined &&
            !state.liveRuns.has(runId));
        if (ended && (yield* removeLogged(name))) removed += 1;
      }
    }
    if (filesDir !== undefined && (yield* fileSystem.exists(filesDir))) {
      for (const entry of yield* fileSystem.readDirectory(filesDir)) {
        const threadPath = path.join(filesDir, entry);
        if (!(yield* isDirectory(threadPath))) continue;
        const state = yield* liveness(decodeURIComponent(entry));
        if (state.kind === "unknown") continue;
        if (state.kind === "gone") {
          yield* fileSystem.remove(threadPath, { recursive: true, force: true });
          removed += 1;
          continue;
        }
        for (const child of yield* fileSystem.readDirectory(threadPath)) {
          if (!child.startsWith(RUN_DIR_PREFIX)) continue;
          if (state.liveRuns.has(decodeURIComponent(child.slice(RUN_DIR_PREFIX.length)))) continue;
          yield* fileSystem.remove(path.join(threadPath, child), { recursive: true, force: true });
          removed += 1;
        }
      }
    }
    yield* Effect.annotateCurrentSpan({ "secret_request.ended_removed": removed });
  }).pipe(
    Effect.catchCause((cause) => Effect.logWarning("Could not sweep ended secret requests", cause)),
    Effect.withSpan("SecretRequests.sweepEnded"),
  );

  const sweep = Effect.andThen(sweepExpired, sweepExpiredFiles);
  yield* sweep;
  // Reading thread state waits for the orchestrator, so the first pass runs after startup.
  const sweepAll = Effect.andThen(sweep, sweepEnded);
  yield* sweepAll.pipe(
    Effect.repeat(Schedule.spaced("1 minute")),
    Effect.delay("30 seconds"),
    Effect.forkScoped,
  );

  return SecretRequests.of({ answer, savedRef, consume, saveToFile, savePasted, sweep: sweepAll });
});

export const layer = Layer.effect(SecretRequests, make);
