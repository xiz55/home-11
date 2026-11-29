// «مساعدك الشخصي» و«وكيل ذكاء»: Claude باشتراك المستخدم نفسه (claude.ai) معروضًا داخل نافذة البرنامج كجزء منه.
// يعمل في جلسة متصفح منفصلة ومعزولة تمامًا (لا تصل إلى بيانات البرنامج ولا إلى جسر الأوامر)، تحفظ تسجيل الدخول فقط.
// الواجهة تحدد مكان العرض ومقاسه؛ ويُخفى فورًا عند قفل الجلسة أو مغادرة الصفحة.
import { BrowserWindow, WebContentsView, ipcMain, session, shell, type IpcMainEvent } from 'electron';

const PARTITION = 'persist:claude-assistant';
const HOME = 'https://claude.ai/new';
// النطاقات المسموح فتحها داخل المساعد (Claude وتسجيل الدخول)؛ أي رابط آخر يُفتح في المتصفح الافتراضي
const ALLOWED = /^https:\/\/([a-z0-9-]+\.)*(claude\.ai|claude\.com|anthropic\.com|claudeusercontent\.com|accounts\.google\.com|google\.com|gstatic\.com|googleusercontent\.com|apple\.com|icloud\.com)(:\d+)?(\/|$)/i;
const CLAUDE = /^https:\/\/([a-z0-9-]+\.)*claude\.(ai|com)(\/|$)/i;

export function setupAssistant(opts: { canShow: (e: IpcMainEvent) => boolean }) {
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
      view.setBackgroundColor('#F7F7F5');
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
