import { checkMarker, connect, deadline, key, localStore, platform, previousState, probeSizes, storageVK } from './checks.js';

const $ = id => document.getElementById(id);
const label = {
  mobile_iphone:'iPhone', mobile_ipad:'iPad', mobile_android:'Android',
  mobile_web:'мобильный сайт', desktop_web:'сайт', desktop_app_messenger:'Мессенджер',
  mobile_android_messenger:'Мессенджер Android', mobile_iphone_messenger:'Мессенджер iPhone',
  unknown:'клиент не указан',
};
const client = platform(location.search);
const embedded = window.parent !== window || !!(window.AndroidBridge || window.webkit?.messageHandlers?.VKWebAppClose ||
  window.ReactNativeWebView);
const report = { probe:'vk-01', at:new Date().toISOString(), client:embedded ? 'unknown' : 'browser',
  signatureChecked:false, checks:{} };
const json = () => JSON.stringify(report,null,2);
let backup, store;
let busy = true;

function setRow(id, state, text) {
  const el = $(id);
  el.textContent = text;
  el.dataset.state = state;
  report.checks[id] = state;
  $('json').textContent = json();
}
function theme(dark) { document.documentElement.dataset.theme = dark ? 'dark' : 'light'; }
theme(matchMedia('(prefers-color-scheme: dark)').matches);
$('client').textContent = embedded ? 'Проверяем связь с ВК…' : 'Браузер · без ВК';

function loadSDK() {
  return new Promise((resolve,reject) => {
    const tag = document.createElement('script');
    tag.src = 'https://cdn.jsdelivr.net/npm/@vkontakte/vk-bridge@3.1.0/dist/browser.min.js';
    tag.crossOrigin = 'anonymous';
    tag.referrerPolicy = 'no-referrer';
    tag.integrity = 'sha384-iiQRsgrJWKnarCly8fu5uFGwb9Rf9FcRWUOJSWEMqoPFe9FVsoo9xMgv6W/9knQz';
    tag.onload = () => resolve(window.vkBridge);
    tag.onerror = () => reject(new Error('sdk'));
    document.head.append(tag);
  });
}

// Контрольные метки сравниваем через localStorage. Другой клиент ВК может заменить облачную метку.
async function storageTest(source, target) {
  const cacheKey = key + '_' + (embedded ? 'vk' : 'web') + '_' + source;
  let expected;
  try { expected = localStorage.getItem(cacheKey); } catch { /* Сравнение будет недоступно. */ }
  const cloud = source === 'cloud';
  const lines = {
    same:'Прошлая запись сохранилась.',
    found:'Запись найдена. На этом устройстве нет метки для сравнения.',
    unknown:'Нет прошлой записи. Это первый запуск или данные не сохранились.',
    missing:'Запись с прошлого запуска не найдена.',
    different:cloud ? 'Метка изменилась. Возможно, пробу открывали на другом устройстве или в другом аккаунте.'
      : 'Найдена другая запись. Сохранность прошлой не подтверждена.',
  };
  const code = mark => mark.slice(7,15).toUpperCase();
  const {after, matched} = await deadline(checkMarker(target,before=>{
    if (report[source]?.error) throw new Error('timeout');
    const old = previousState(before,expected);
    report[source] = { previous:old, comparisonSaved:false };
    setRow(source+'Before', old === 'same' ? 'ok' : old === 'missing' || old === 'different' ? 'warn' : 'skip',
      lines[old] + (cloud && before ? ' Код ' + code(before) + '.' : ''));
  }), cloud ? 20000 : 6000);
  report[source].matched = matched;
  if (!matched) {
    setRow(source+'Now','warn','Прочитали не то, что записали. Сохранение не подтверждено.');
    return;
  }
  try {
    localStorage.setItem(cacheKey,after);
    report[source].comparisonSaved = localStorage.getItem(cacheKey) === after;
  } catch { /* Возможна блокировка localStorage во фрейме. */ }
  const saved = report[source].comparisonSaved;
  setRow(source+'Now',saved ? 'ok' : 'warn',
    (cloud ? 'ВК вернул тот же код ' + code(after) + '.' : 'Тестовая запись сохранена и прочитана.') +
    (saved ? '' : ' Не удалось сохранить метку для следующего сравнения.'));
}
function failure(source, error) {
  report[source] = { ...report[source], error:error?.message === 'timeout' ? 'timeout' : 'unavailable' };
  if (!report[source].previous) setRow(source+'Before','skip','Сравнение недоступно.');
  setRow(source+'Now','warn',report[source].error === 'timeout'
    ? 'Нет ответа. Запись не подтверждена.' : 'Не удалось записать и прочитать тестовые данные.');
}
async function deviceCheck() {
  let db;
  try {
    db = await deadline(localStore(embedded ? 'vk' : 'web'));
    await storageTest('local',db);
  } catch (error) { failure('local',error); }
  finally { db?.close(); }
}
async function vkCheck() {
  let bridge;
  if (embedded) {
    try {
      bridge = await deadline(loadSDK(),9000);
      if (!bridge?.isEmbedded()) throw new Error('standalone');
      const info = await connect(bridge,true);
      report.client = client;
      $('client').textContent = 'ВК · ' + label[client];
      if (info.dark !== null) theme(info.dark);
      document.documentElement.style.setProperty('--top',info.top+'px');
      document.documentElement.style.setProperty('--bottom',info.bottom+'px');
      setRow('bridge','ok','ВК ответил на запрос запуска. Это не проверка личности.');
    } catch (error) {
      $('client').textContent = 'Подключение к ВК не подтверждено';
      report.bridgeFailure = ['timeout','standalone','sdk'].includes(error?.message) ? error.message : 'init';
      setRow('bridge','warn',report.bridgeFailure === 'sdk' ? 'Не загрузилась библиотека ВК.' : 'Не удалось установить связь с ВК.');
      bridge = null;
    }
  } else {
    setRow('bridge','skip','Страница открыта напрямую в браузере.');
  }
  if (!bridge) {
    setRow('cloudBefore','skip','Облако ВК не проверено.');
    setRow('cloudNow','skip','Запросов к хранилищу ВК не было.');
    $('context').textContent = 'Для проверки облака откройте эту страницу как мини-приложение внутри ВКонтакте.';
    return;
  }
  store = storageVK(bridge);
  $('context').textContent = 'Для сравнения между устройствами нужна подтверждённая запись в облаке.';
  try {
    await storageTest('cloud',store);
    if (report.cloud.matched) {
      $('context').textContent = 'На другом устройстве с тем же аккаунтом этот код должен появиться в строке «Прошлая запись в облаке».';
      $('sizes').textContent = 'Размер записи ещё не проверяли.';
    }
  } catch (error) { failure('cloud',error); }
}
async function workout() {
  try {
    const data = await deadline(import('./engine.js').then(m=>m.probeEngine()),60000);
    const { loadMs,runMs,recordedSteps,sessions,backupBytes } = data;
    report.engine = { loadMs:Math.round(loadMs), runMs:Math.round(runMs), recordedSteps, sessions, backupBytes };
    setRow('workout','ok',data.exercise + '. ' + data.recorded + '.');
    backup = new Blob([data.backupFile],{type:'application/octet-stream'});
    setRow('backup','ok','Одна тренировка и один подход. Движок проверил восстановление в памяти.');
    $('shareBackup').disabled = $('downloadBackup').disabled = false;
  } catch (error) {
    const code = ['wasm-fetch','wasm-hash','wasm-start','wasm-run','wasm-copy','timeout'].includes(error?.message)
      ? error.message : 'unsupported';
    report.engine = {error:code};
    const copyError = code === 'wasm-copy';
    setRow('workout',copyError ? 'ok':'warn',copyError ? 'Тестовый подход записан.' :
      code === 'wasm-fetch' ? 'Не удалось загрузить движок. Проверьте соединение.' :
      code === 'timeout' ? 'Движок не ответил за минуту.' : 'Не получилось выполнить тестовую тренировку.');
    setRow('backup',copyError ? 'warn':'skip',copyError ? 'Копия не прошла проверку.' : 'Нет результата тренировки.');
  }
}
async function timer() {
  const start = Date.now();
  let hidden = document.hidden;
  const observe = () => { hidden ||= document.hidden; };
  document.addEventListener('visibilitychange',observe);
  for (;;) {
    const remaining = 10000 - (Date.now()-start);
    if (remaining <= 0 || remaining > 10000) break;
    setRow('timer','wait','До конца отдыха ' + Math.ceil(remaining/1000) + ' с');
    await new Promise(resolve=>setTimeout(resolve,Math.min(remaining,1000)));
  }
  document.removeEventListener('visibilitychange',observe);
  const elapsed = Date.now()-start;
  report.timer = { elapsedMs:elapsed, hidden };
  const ok = elapsed >= 10000 && elapsed < 11000;
  setRow('timer',ok?'ok':'warn',ok ? '10 секунд прошли вовремя.' :
    'Вместо 10 секунд прошло ' + Math.round(elapsed/1000) + ' с.' + (hidden ? ' Страница была скрыта.' : ''));
}
function summary() {
  const pending = Object.keys(report.checks).length < 8 || Object.values(report.checks).includes('wait');
  const warnings = Object.values(report.checks).includes('warn') ||
    (report.capacity && (!report.capacity.cleaned || report.capacity.failed || report.capacity.sizes.some(row=>!row.match)));
  const head = $('summary');
  head.classList.toggle('warn',!!warnings);
  const parts = [];
  if (!embedded) parts.push('Открыто в браузере. Облако ВК не проверено.');
  if (report.capacity?.interrupted) parts.push('Замер прервался. Откройте пробу заново и проверьте устройства по очереди.');
  else if (report.capacity?.failed || report.capacity?.cleaned === false) parts.push('Не удалось завершить замер. См. «Подробности».');
  else if (report.capacity?.sizes.some(row=>!row.match)) parts.push('ВК вернул часть строк с изменениями. Результаты замера в «Подробностях».');
  else if (warnings) parts.push('Есть замечания. Подробности ниже.');
  else if (pending) parts.push('Проверяем устройство и тренировку…');
  else if (report.local?.previous !== 'same' || (embedded && report.cloud?.previous !== 'same')) {
    parts.push('Для сравнения записей закройте и снова откройте пробу.');
  } else if (embedded && report.cloud?.matched) parts.push('Прошлые записи совпали. Тестовый подход сохранён в памяти.');
  else parts.push('Запись на устройстве сохранилась.');
  head.textContent = parts.join(' ');
  $('json').textContent = json();
}
function enable() {
  for (const id of ['report','downloadReport','copyReport','reload']) $(id).disabled = busy;
  $('measure').disabled = busy || !report.cloud?.matched || report.capacity?.cleaned === false;
}
$('measure').onclick = async () => {
  if (!store || busy) return;
  busy = true;
  enable();
  $('sizes').textContent = 'Сравниваем записи…';
  let cache;
  try { cache = localStorage; } catch { /* Встроенный браузер может запретить доступ. */ }
  const result = report.capacity = await probeSizes(store,cache);
  const lines = result.sizes.map(row=>row.sent+' символов — '+(row.match?'совпали':'получено '+row.received+', содержимое отличается'));
  if (result.interrupted) lines.push('Образец исчез или заменён. Повторите замер на одном устройстве.');
  else if (result.failed) lines.push('Замер прервался. Доступный размер не определён.');
  lines.push(result.cleaned ? 'Удаление временной записи подтверждено.' : 'Не удалось подтвердить удаление временной записи.');
  $('sizes').textContent = lines.join('\n');
  busy = false;
  enable();
  summary();
};
const reportBlob = () => new Blob([json()],{type:'application/json'});
const reportName = 'stimul-vk-probe.json';
const backupName = 'stimul-vk-test.stimulbackup';
function download(blob,name,feedback) {
  try {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.append(a);
    setTimeout(()=>URL.revokeObjectURL(a.href),60000);
    a.click();
    a.remove();
    $(feedback).textContent = 'Запрошено скачивание. Проверьте, появился ли файл в загрузках.';
  } catch { $(feedback).textContent = 'Клиент не поддерживает скачивание.'; }
}
async function share(blob,name,feedback) {
  try {
    const file = new File([blob],name,{type:blob.type});
    if (navigator.share && navigator.canShare?.({files:[file]}) !== false) {
      await navigator.share({files:[file]});
      $(feedback).textContent = 'Файл передан в меню «Поделиться».';
    } else download(blob,name,feedback);
  } catch (error) {
    $(feedback).textContent = error?.name === 'AbortError' ? 'Отправка отменена.' :
      'Не удалось поделиться. В подробностях можно скачать файл.';
  }
}
$('copyReport').onclick = async () => {
  try {
    await navigator.clipboard.writeText(json());
    $('copyStatus').textContent = 'Отчёт скопирован.';
  } catch { $('copyStatus').textContent = 'Выделите и скопируйте текст отчёта ниже.'; }
};
$('report').onclick = ()=>share(reportBlob(),reportName,'feedback');
$('downloadReport').onclick = ()=>download(reportBlob(),reportName,'copyStatus');
$('downloadBackup').onclick = ()=>download(backup,backupName,'fileStatus');
$('shareBackup').onclick = ()=>share(backup,backupName,'fileStatus');
$('reload').onclick = ()=>location.reload();

const tasks = [vkCheck(),deviceCheck(),workout(),timer()];
summary();
Promise.allSettled(tasks.map(task=>task.finally(summary))).then(()=>{
  for (const el of document.querySelectorAll('dd')) {
    if (!el.dataset.state || el.dataset.state==='wait') setRow(el.id,'warn','Не удалось завершить проверку.');
  }
  busy = false;
  enable();
  summary();
});
