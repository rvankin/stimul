// Проба использует готовый движок общей страницы без сборки и без доступа к журналам.
const sha256 = '01190970c1160cb455ceddd8d6dcb793f38ad03b60e4537ab186508bb18ea062';
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

// Минимальный WASI для этого модуля, как в MiniApps/Web/src/wasi.ts.
// Никаких файлов, переменных окружения, передачи сообщений Swift в консоль и отчёт.
function wasi(module, memory) {
  const view = () => new DataView(memory().buffer);
  const empty = (count, size) => {
    view().setUint32(count, 0, true);
    view().setUint32(size, 0, true);
    return 0;
  };
  const imports = {
    args_sizes_get: empty, environ_sizes_get: empty,
    args_get: () => 0, environ_get: () => 0,
    clock_res_get(_id, result) {
      view().setBigUint64(result, 1000n, true);
      return 0;
    },
    clock_time_get(id, _precision, result) {
      const ns = id === 0 ? BigInt(Date.now()) * 1000000n : BigInt(Math.round(performance.now() * 1e6));
      view().setBigUint64(result, ns, true);
      return 0;
    },
    random_get(ptr, size) {
      for (let i = 0; i < size; i += 65536) {
        crypto.getRandomValues(new Uint8Array(memory().buffer, ptr + i, Math.min(65536, size - i)));
      }
      return 0;
    },
    proc_exit() { throw new Error('wasm-exit'); },
  };
  for (const { name } of WebAssembly.Module.imports(module)) {
    // EBADF для файловых дескрипторов, ENOSYS для остальных неподдерживаемых вызовов.
    imports[name] ??= () => name.startsWith('fd_') ? 8 : 52;
  }
  return { wasi_snapshot_preview1: imports };
}

async function bridge(bytes) {
  const module = await WebAssembly.compile(bytes);
  const instance = await WebAssembly.instantiate(module, wasi(module, () => instance.exports.memory));
  const { memory, _initialize, stimul_alloc, stimul_call, stimul_free } = instance.exports;
  _initialize();
  return (cmd, args = {}) => {
    const data = encoder.encode(JSON.stringify({ cmd, args, now: Date.now(), utcOffset: 0 }));
    const input = stimul_alloc(data.length) >>> 0;
    new Uint8Array(memory.buffer, input, data.length).set(data);
    const output = stimul_call(input, data.length) >>> 0;
    stimul_free(input, data.length);
    // Вызов мог увеличить память. Для ответа заново берём буфер.
    const length = new DataView(memory.buffer).getUint32(output, true);
    const text = decoder.decode(new Uint8Array(memory.buffer, output + 4, length));
    stimul_free(output, length + 4);
    const result = JSON.parse(text);
    if (result.error) throw new Error('wasm-command');
    return result;
  };
}

export async function probeEngine({ fetcher = globalThis.fetch } = {}) {
  let stage = 'wasm-fetch';
  try {
    const start = performance.now();
    const response = await fetcher('./stimul-01190970c116.wasm', {
      credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
    });
    if (!response.ok) throw new Error(stage);
    const bytes = await response.arrayBuffer();
    stage = 'wasm-hash';
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    if (Array.from(digest, b => b.toString(16).padStart(2, '0')).join('') !== sha256) throw new Error(stage);

    stage = 'wasm-start';
    const call = await bridge(bytes);
    const loaded = performance.now();
    const id = () => crypto.randomUUID();
    call('load', { language: 'ru', install: { epoch: 1, deviceID: id(), nextSeq: 1 } });
    stage = 'wasm-run';
    call('dayPlan', { resume: true });
    const { day, selection } = call('oneOffSheet', { seed: '1' }).screen;
    call('startOneOff', { day, selection, ids: { assignment: id(), action: id() } });
    const session = id();
    const { exercise, reference, draft } = call('startWorkout', { ids: { session, claim: id(), action: id() } }).screen;
    const { weight, explicitWeight, reps, rir, reserve, toFailure } = draft;
    const input = { reference, weight, explicitWeight, reps, rir, reserve };
    call('draft', input);
    const completed = call('set', { ...input, toFailure, ids: { action: id() } });
    const recorded = completed.screen.recorded;
    if (completed.steps?.length !== 1 || !exercise || !recorded) throw new Error(stage);

    stage = 'wasm-copy';
    const copy = call('backup', { includeWorkout: true, source: 'Browser' }).screen;
    const { kind, archiveVersion, payload } = JSON.parse(copy.file);
    const [saved] = payload.history;
    const sets = saved.exercises.flatMap(item => item.sets);
    if (kind !== 'stimul-backup' || archiveVersion !== 1 || !copy.includedWorkout ||
        copy.sessions !== 1 || payload.history.length !== 1 || saved.id.toLowerCase() !== session ||
        sets.length !== 1 || sets[0].reps !== reps) throw new Error(stage);
    // Валидация самим движком без замены состояния и без записи на устройство.
    const preview = call('restoreBackup', { file: copy.file, epoch: 2 }).screen;
    if (preview.kind !== 'restoreBackup' || preview.sessions !== 1) throw new Error(stage);
    return {
      backupFile: copy.file, backupBytes: encoder.encode(copy.file).length,
      loadMs: loaded - start, runMs: performance.now() - loaded,
      recordedSteps: completed.steps.length, sessions: preview.sessions, exercise, recorded,
    };
  } catch {
    // Сетевые ошибки могут содержать адрес страницы и параметры запуска.
    throw new Error(stage);
  }
}
