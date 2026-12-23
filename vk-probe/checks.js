// Никакой авторизации. Только синтетическая метка и один временный ключ для замера.
export const key = 'stimul_vk_probe_v1';
const stamp = () => 'probe1_' + crypto.randomUUID();

export async function deadline(task, ms = 6000) {
  let timer;
  try {
    return await Promise.race([task, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), ms);
    })]);
  } finally { clearTimeout(timer); }
}

// Параметры запуска не используются для входа, имена платформ служат только для подписи отчёта.
export function platform(search) {
  const name = new URLSearchParams(search).get('vk_platform');
  return ['mobile_iphone','mobile_ipad','mobile_android','mobile_web','desktop_web',
    'desktop_app_messenger','mobile_android_messenger','mobile_iphone_messenger'].includes(name) ? name : 'unknown';
}

export async function connect(bridge, embedded) {
  if (!embedded) return null;
  const init = await deadline(bridge.send('VKWebAppInit'));
  if (init?.result !== true) throw new Error('init');
  let config;
  try { config = await deadline(bridge.send('VKWebAppGetConfig'), 2500); } catch { /* старый клиент */ }
  const inset = x => Number.isFinite(x) ? Math.min(140, Math.max(0, x)) : 0;
  const scheme = config?.scheme;
  return { top:inset(config?.insets?.top), bottom:inset(config?.insets?.bottom),
    dark: ['space_gray','vkcom_dark'].includes(scheme) ? true :
      ['bright_light','vkcom_light'].includes(scheme) ? false : null };
}

export function storageVK(bridge) {
  return {
    async read(name) {
      const result = await deadline(bridge.send('VKWebAppStorageGet', {keys:[name]}));
      const rows = result?.keys;
      if (!Array.isArray(rows) || rows.length !== 1 || rows[0]?.key !== name ||
          typeof rows[0].value !== 'string') throw new Error('read');
      return rows[0].value || null;
    },
    async write(name, value) {
      const result = await deadline(bridge.send('VKWebAppStorageSet', {key:name, value}));
      if (result?.result !== true) throw new Error('write');
    }
  };
}

// Отдельная база пробы. Ключи и записи Telegram, MAX и приложения не перечисляются.
export async function localStore(scope) {
  const db = await new Promise((resolve,reject) => {
    const req = indexedDB.open(key + '_' + scope, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('test');
    req.onerror = req.onblocked = () => reject(new Error('database'));
    req.onsuccess = () => {
      req.result.onversionchange = () => req.result.close();
      resolve(req.result);
    };
  });
  const op = (mode, action) => new Promise((resolve,reject) => {
    const tx = db.transaction('test',mode);
    const req = action(tx.objectStore('test'));
    tx.oncomplete = () => resolve(req.result ?? null);
    tx.onabort = () => reject(new Error('transaction'));
  });
  return { read: name => op('readonly',s=>s.get(name)),
    write: (name,value) => op('readwrite',s=>s.put(value,name)), close:()=>db.close() };
}

export async function checkMarker(store, onPrevious = () => {}) {
  const before = await store.read(key);
  if (before !== null && (typeof before !== 'string' || !/^probe1_[0-9a-f-]{36}$/.test(before))) {
    throw new Error('unexpected');
  }
  onPrevious(before);
  const after = stamp();
  await store.write(key,after);
  const matched = await store.read(key) === after;
  return { before, after, matched };
}

export function previousState(before, expected) {
  if (!expected) return before ? 'found' : 'unknown';
  if (!before) return 'missing';
  return before === expected ? 'same' : 'different';
}

// Имя остаётся на устройстве до подтверждения очистки. После обрыва используем тот же ключ.
const pending = key + '_size';
function sampleKey(cache) {
  try {
    const saved = cache.getItem(pending);
    if (/^[0-9a-f]{32}$/.test(saved)) return pending + '_' + saved;
    const id = crypto.randomUUID().replaceAll('-','');
    cache.setItem(pending,id);
    if (cache.getItem(pending) === id) return pending + '_' + id;
  } catch { /* Если localStorage закрыт, есть один резервный ключ. */ }
  return pending;
}

// Отказ в запросе не означает заполнение. Замер запускается только кнопкой, без поиска общей ёмкости.
export async function probeSizes(store, cache) {
  const name = sampleKey(cache);
  const result = { sizes:[], failed:false, cleaned:false, interrupted:false };
  let writing = false;
  let uncertain = false;
  let prefix;
  try {
    const previous = await store.read(name);
    if (previous !== null && !/^probe1_[0-9a-f-]{36}Q+Z?$/.test(previous)) {
      return { ...result, failed:true };
    }
    prefix = stamp();
  } catch { return { ...result, failed:true }; }
  try {
    for (const sent of [2236,3000,4096]) {
      const sample = prefix.padEnd(sent - 1,'Q') + 'Z';
      writing = true;
      await store.write(name, sample);
      writing = false;
      const value = await store.read(name);
      if (!value?.startsWith(prefix)) return { ...result, interrupted:true };
      result.sizes.push({ sent, received:value.length, match:value === sample });
    }
  } catch (error) {
    result.failed = true;
    uncertain = writing && error?.message === 'timeout';
  }
  try {
    // Во второй вкладке тоже могли запустить замер. Не очищаем чужую запись.
    const current = await store.read(name);
    if (current === null) {
      result.interrupted = !result.failed;
      result.cleaned = result.failed && !uncertain;
    } else if (current.startsWith(prefix)) {
      await store.write(name,'');
      // Наш таймаут не отменяет запись в ВК. Даже пустой ответ не исключает позднюю запись.
      result.cleaned = await store.read(name) === null && !uncertain;
    } else result.interrupted = true;
    if (result.cleaned && name !== pending && pending + '_' + cache.getItem(pending) === name) {
      cache.removeItem(pending);
    }
  } catch { /* Отдельно показываем, что очистка не подтверждена. */ }
  return result;
}
