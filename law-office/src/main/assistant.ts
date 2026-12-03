// «مساعدك الشخصي» و«وكيل ذكاء»: Claude باشتراك المستخدم نفسه (claude.ai) معروضًا داخل نافذة البرنامج كجزء منه.
// يعمل في جلسة متصفح منفصلة ومعزولة تمامًا (لا تصل إلى بيانات البرنامج ولا إلى جسر الأوامر)، تحفظ تسجيل الدخول فقط.
// الواجهة تحدد مكان العرض ومقاسه؛ ويُخفى فورًا عند قفل الجلسة أو مغادرة الصفحة.
import fs from 'node:fs';
import path from 'node:path';
import { BrowserWindow, systemPreferences, WebContentsView, dialog, ipcMain, nativeImage, session, shell, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron';

const PARTITION = 'persist:claude-assistant';
const HOME = 'https://claude.ai/new';
// النطاقات المسموح فتحها داخل المساعد (Claude وتسجيل الدخول)؛ أي رابط آخر يُفتح في المتصفح الافتراضي
const ALLOWED = /^https:\/\/([a-z0-9-]+\.)*(claude\.ai|claude\.com|anthropic\.com|claudeusercontent\.com|accounts\.google\.com|google\.com|gstatic\.com|googleusercontent\.com|apple\.com|icloud\.com)(:\d+)?(\/|$)/i;
const CLAUDE = /^https:\/\/([a-z0-9-]+\.)*claude\.(ai|com)(\/|$)/i;

export function setupAssistant(opts: { canShow: (e: IpcMainEvent | IpcMainInvokeEvent) => boolean; dataDir: string }) {
  // صورة «مساعدك الشخصي»: يختارها المستخدم من جهازه وتُحفظ في مجلد بيانات هذا الجهاز فقط (لا ترفع ولا تُزامن)
  const avatarFile = path.join(opts.dataDir, 'assistant-avatar.jpg');
  const avatarUrl = () => (fs.existsSync(avatarFile) ? `data:image/jpeg;base64,${fs.readFileSync(avatarFile).toString('base64')}` : null);
  ipcMain.handle('assistant:avatar', (e) => (opts.canShow(e) ? avatarUrl() : null));
  ipcMain.handle('assistant:avatar-pick', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (!win || !opts.canShow(e)) return null;
    view?.setVisible(false);
    const r = await dialog.showOpenDialog(win, { title: 'اختر صورة المساعد', filters: [{ name: 'صور', extensions: ['jpg', 'jpeg', 'png', 'webp', 'heic'] }], properties: ['openFile'] });
    if (r.canceled || !r.filePaths[0]) return avatarUrl();
    let img = nativeImage.createFromPath(r.filePaths[0]);
    if (img.isEmpty()) throw new Error('تعذر قراءة الصورة. اختر صورة بصيغة JPG أو PNG.');
    // قص مربع حول أعلى الصورة (الوجه غالبًا) ثم تصغيره
    const { width: w, height: h } = img.getSize();
    const side = Math.min(w, h);
    img = img.crop({ x: Math.round((w - side) / 2), y: h > w ? Math.round((h - side) * 0.35) : 0, width: side, height: side });
    if (side > 512) img = img.resize({ width: 512, height: 512, quality: 'best' });
    fs.writeFileSync(avatarFile, img.toJPEG(88));
    return avatarUrl();
  });
  ipcMain.handle('assistant:avatar-reset', (e) => {
    if (opts.canShow(e)) fs.rmSync(avatarFile, { force: true });
    return null;
  });

  let view: WebContentsView | null = null;
  const ses = session.fromPartition(PARTITION);
  // متصفح عادي (دون علامة Electron) حتى تعمل صفحات تسجيل الدخول كما في Chrome
  ses.setUserAgent(ses.getUserAgent().replace(/\s*Electron\/[\d.]+/, '').replace(/\s*LawOfficeManager\/[\d.]+/, ''));
  // الميكروفون (المحادثة الصوتية في Claude) والحافظة لـ claude.ai فقط
  ses.setPermissionRequestHandler((wc, perm, cb, details) => {
    const origin = (details as { requestingUrl?: string }).requestingUrl ?? wc.getURL();
    cb(['media', 'clipboard-sanitized-write', 'clipboard-read', 'fullscreen'].includes(perm) && CLAUDE.test(origin));
  });

  const ensure = (win: BrowserWindow) => {
    if (!view) {
      view = new WebContentsView({ webPreferences: { partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false } });
      view.setBackgroundColor('#FAF9F5');
      const wc = view.webContents;
      wc.setWindowOpenHandler(({ url }) => {
        if (ALLOWED.test(url)) return { action: 'allow', overrideBrowserWindowOptions: { width: 520, height: 720, autoHideMenuBar: true, webPreferences: { partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false } } };
        if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
        return { action: 'deny' };
      });
      wc.on('will-navigate', (e, url) => {
        if (!ALLOWED.test(url)) {
          e.preventDefault();
          if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
        }
      });
      void wc.loadURL(HOME);
    }
    if (!win.contentView.children.includes(view)) win.contentView.addChildView(view);
    return view;
  };

  ipcMain.on('assistant:show', (e, r: { x: number; y: number; width: number; height: number }) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (!win || !opts.canShow(e)) return;
    const v = ensure(win);
    const z = e.sender.getZoomFactor();
    const n = (x: unknown) => Math.max(0, Math.round(Number(x) * z) || 0);
    v.setBounds({ x: n(r?.x), y: n(r?.y), width: n(r?.width), height: n(r?.height) });
    v.setVisible(true);
    // ماك: يطلب إذن الميكروفون من النظام مرة واحدة (للمحادثة الصوتية)
    if (process.platform === 'darwin' && systemPreferences.getMediaAccessStatus('microphone') === 'not-determined') void systemPreferences.askForMediaAccess('microphone');
  });
  ipcMain.on('assistant:hide', () => view?.setVisible(false));
  ipcMain.on('assistant:home', () => void view?.webContents.loadURL(HOME));

  return {
    hide() {
      view?.setVisible(false);
    },
    /** للاختبارات: حالة العرض */
    state() {
      return view ? { visible: view.getVisible(), bounds: view.getBounds(), url: view.webContents.getURL() } : null;
    },
  };
}
