/**
 * Đồng bộ cho app "Xếp trận CLB".
 * Lưu toàn bộ dữ liệu app thành một file JSON trong Google Drive của bạn.
 *
 * Cài đặt (làm 1 lần):
 *   1. Đổi SECRET bên dưới thành một mã của riêng bạn (dài, khó đoán).
 *   2. Deploy → New deployment → Web app; Execute as: Me; Who has access: Anyone.
 *   3. Copy "Web app URL", dán vào app: Trang chủ → Đồng bộ → Cài đặt.
 *
 * Giao thức:
 *   GET  ?key=…&op=ping              → { ok, rev, at, dev, size }
 *   GET  ?key=…&op=get[&since=rev]   → { ok, rev, at, dev, data } (hoặc { ok, rev, same:true } nếu không đổi)
 *   POST { key, op:'put', base, data, dev[, force] } → { ok, rev, at } | { ok:false, err:'conflict', rev, at, dev }
 *   "rev" tăng 1 sau mỗi lần ghi. Ghi chỉ thành công khi base == rev hiện tại (hoặc force),
 *   nên hai máy không thể vô tình ghi đè lên nhau.
 */
const SECRET = 'DOI-MA-NAY-THANH-MA-RIENG-CUA-BAN';
const FOLDER_NAME = 'XepTran Sync';
const KEEP_BACKUPS = 10;                 // số bản cũ giữ lại trong thư mục "Bản cũ"
const BACKUP_EVERY_MS = 30 * 60 * 1000;  // tối đa 1 bản cũ mỗi 30 phút

function doGet(e) { return handle_((e && e.parameter) || {}); }
function doPost(e) {
  let body = {};
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { return out_({ ok: false, err: 'bad-json' }); }
  return handle_(body);
}

function handle_(p) {
  if (SECRET.indexOf('DOI-MA-NAY') === 0) return out_({ ok: false, err: 'secret-not-set' });
  if (String(p.key || '') !== SECRET) return out_({ ok: false, err: 'key' });
  const op = p.op || 'get';
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return out_({ ok: false, err: 'busy' });
  try {
    const props = PropertiesService.getScriptProperties();
    const meta = JSON.parse(props.getProperty('meta') || '{"rev":0,"at":0,"dev":"","bakAt":0}');
    if (op === 'ping') return out_({ ok: true, rev: meta.rev, at: meta.at, dev: meta.dev, size: meta.size || 0 });
    if (op === 'get') {
      if (p.since !== undefined && p.since !== '' && Number(p.since) === meta.rev) return out_({ ok: true, rev: meta.rev, same: true });
      return out_({ ok: true, rev: meta.rev, at: meta.at, dev: meta.dev, data: meta.rev ? dataFile_().getBlob().getDataAsString('UTF-8') : null });
    }
    if (op === 'put') {
      if (typeof p.data !== 'string' || !p.data) return out_({ ok: false, err: 'no-data' });
      try { JSON.parse(p.data); } catch (err) { return out_({ ok: false, err: 'bad-data' }); }
      if (!p.force && Number(p.base) !== meta.rev) return out_({ ok: false, err: 'conflict', rev: meta.rev, at: meta.at, dev: meta.dev });
      const f = dataFile_();
      if (meta.rev && Date.now() - (meta.bakAt || 0) > BACKUP_EVERY_MS) { backup_(f, meta.rev); meta.bakAt = Date.now(); }
      f.setContent(p.data);
      meta.rev += 1; meta.at = Date.now(); meta.dev = String(p.dev || '').slice(0, 60); meta.size = p.data.length;
      props.setProperty('meta', JSON.stringify(meta));
      return out_({ ok: true, rev: meta.rev, at: meta.at });
    }
    return out_({ ok: false, err: 'op' });
  } finally {
    lock.releaseLock();
  }
}

function folder_() {
  const it = DriveApp.getFoldersByName(FOLDER_NAME);
  return it.hasNext() ? it.next() : DriveApp.createFolder(FOLDER_NAME);
}
function dataFile_() {
  const fo = folder_(), it = fo.getFilesByName('xeptran-data.json');
  return it.hasNext() ? it.next() : fo.createFile('xeptran-data.json', '{}', 'application/json');
}
function backup_(f, rev) {
  const fo = folder_(), it = fo.getFoldersByName('Bản cũ'), bk = it.hasNext() ? it.next() : fo.createFolder('Bản cũ');
  const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd-HHmm');
  f.makeCopy(`xeptran-${stamp}-rev${rev}.json`, bk);
  const files = []; const fi = bk.getFiles(); while (fi.hasNext()) files.push(fi.next());
  files.sort((a, b) => b.getDateCreated() - a.getDateCreated()).slice(KEEP_BACKUPS).forEach((x) => x.setTrashed(true));
}
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/** Chạy tay trong trình soạn thảo để cấp quyền Drive lần đầu và kiểm tra. */
function kiemTra() {
  const f = dataFile_();
  Logger.log('Thư mục: ' + FOLDER_NAME + ' · file: ' + f.getName() + ' · meta: ' + PropertiesService.getScriptProperties().getProperty('meta'));
}
