/* AstralZone — логика сайта. Аккаунты, новости и обращения хранятся в Supabase. */

/* ===== НАСТРОЙКИ ===== */
const SUPABASE_URL = "https://qqkzdirqxslmefodmgua.supabase.co";
const SUPABASE_KEY = "sb_publishable_pLYxQcWdQwVJ73HGyp9tfw_ILF74jEv";

/* Вставь сюда ссылки на свои каналы. Пока строка пустая, кнопка не показывается. */
const LINKS = {
    telegram: "https://t.me/+9K-vuR3JRcUzN2Fi",
    discord: "https://discord.gg/rWCz9NqzC"
};

/* Запоминаем параметры адреса ДО инициализации Supabase, чтобы не потерять статус подтверждения почты. */
const INITIAL_SEARCH = new URLSearchParams(window.location.search);
const INITIAL_HASH = new URLSearchParams(window.location.hash.replace(/^#/, ""));

const sb = window.supabase
    ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY)
    : null;

let currentUser = null;
const NO_CONNECTION = "Не удалось подключиться к серверу. Проверь интернет и обнови страницу.";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NICK_RE = /^[A-Za-z0-9_]{3,16}$/;

function humanError(error) {
    const m = ((error && error.message) || "").toLowerCase();
    if (m.includes("invalid login credentials")) return "Неверный логин или пароль.";
    if (m.includes("already registered")) return "Аккаунт с такой почтой уже есть. Попробуй войти.";
    if (m.includes("database error")) return "Не удалось создать аккаунт. Возможно, такой ник уже занят.";
    if (m.includes("password should be")) return "Пароль слишком простой. Используй не меньше 8 символов.";
    if (m.includes("rate limit") || m.includes("too many")) return "Слишком много попыток. Подожди немного и повтори.";
    if (m.includes("failed to fetch") || m.includes("network")) return "Нет связи с сервером. Проверь интернет.";
    console.error("Supabase error:", error);
    return "Что-то пошло не так (" + ((error && error.message) || "неизвестная ошибка") + ").";
}

/* ===== АККАУНТ ===== */
const Auth = {
    nick() {
        if (!currentUser) return null;
        const meta = currentUser.user_metadata || {};
        return meta.nick || currentUser.email;
    },

    async register(nick, email, password) {
        if (!sb) return { error: NO_CONNECTION };

        // Быстрая проверка, не занят ли ник
        const check = await sb.rpc("nick_available", { p_nick: nick });
        if (!check.error && check.data === false) return { error: "Этот ник уже занят. Выбери другой." };

        // После клика по ссылке в письме Supabase вернёт игрока на главную с ?confirmed=1
        const emailRedirectTo = new URL("index.html?confirmed=1", window.location.href).href;

        const { data, error } = await sb.auth.signUp({
            email,
            password,
            options: { data: { nick }, emailRedirectTo }
        });
        if (error) return { error: humanError(error) };
        if (data.user && data.user.identities && data.user.identities.length === 0)
            return { error: "Аккаунт с такой почтой уже есть. Попробуй войти." };
        return { needsConfirm: !data.session };
    },

    async login(login, password) {
        if (!sb) return { error: NO_CONNECTION };

        // Если ввели почту, входим напрямую
        if (login.includes("@")) {
            const { error } = await sb.auth.signInWithPassword({ email: login, password });
            return error ? { error: humanError(error) } : {};
        }

        // Иначе это ник: вход идёт через Edge Function login-by-nick
        const { data, error } = await sb.functions.invoke("login-by-nick", { body: { nick: login, password } });
        if (error) {
            const status = error.context && error.context.status;
            let body = null;
            try { body = await error.context.json(); } catch {}
            if (status === 401 && body && body.error === "invalid_credentials")
                return { error: "Неверный ник или пароль." };
            if (status === 401)
                return { error: "Вход по нику пока не настроен на сервере. Войди по почте." };
            if (status === 403) return { error: "Почта не подтверждена. Открой письмо от нас и перейди по ссылке." };
            if (status === 404) return { error: "Вход по нику ещё не настроен. Войди по почте." };
            return { error: humanError(error) };
        }
        if (!data || !data.session) return { error: "Неверный ник или пароль." };

        const res = await sb.auth.setSession({
            access_token: data.session.access_token,
            refresh_token: data.session.refresh_token
        });
        return res.error ? { error: humanError(res.error) } : {};
    },

    async logout() { if (sb) await sb.auth.signOut(); }
};

async function saveSupportMessage(msg) {
    if (!sb) return NO_CONNECTION;
    const { error } = await sb.from("support_messages").insert(msg);
    return error ? "Не удалось отправить. Попробуй ещё раз." : null;
}

if (sb) {
    sb.auth.onAuthStateChange((event, session) => {
        currentUser = session ? session.user : null;
        renderAccount();
    });
}

/* ===== УВЕДОМЛЕНИЕ (ТОСТ) ===== */
let toastEl, toastTimer;
function toast(text) {
    if (!toastEl) {
        toastEl = document.createElement("div");
        toastEl.className = "toast";
        toastEl.setAttribute("role", "status");
        document.body.appendChild(toastEl);
    }
    toastEl.textContent = text;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 4500);
}

/* ===== ИКОНКИ ===== */
const ICON_PATHS = {
    tg: "M9.78 18.65l.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.3 3.64 12c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.33 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71L12.6 16.3l-1.99 1.93c-.23.23-.42.42-.83.42z",
    discord: "M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z"
};

const AUTH_ICONS = {
    discord: `<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="${ICON_PATHS.discord}"/></svg>`,
    google: '<svg width="24" height="24" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>'
};

const OAUTH_PROVIDERS = [
    { id: "discord", name: "Discord" }
    // , { id: "google", name: "Google" }
];

/* ===== TELEGRAM И DISCORD ===== */
function socialLinks() {
    const items = [
        ["Telegram", LINKS.telegram, "tg", ICON_PATHS.tg],
        ["Discord", LINKS.discord, "ds", ICON_PATHS.discord]
    ];

    return items.filter(([, url]) => /^https:\/\//i.test(url)).map(([name, url, type, d]) => {
        const a = document.createElement("a");
        a.className = `social-btn social-${type}`;
        a.href = url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.title = name;
        a.setAttribute("aria-label", name);

        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("width", "22");
        svg.setAttribute("height", "22");
        svg.setAttribute("fill", "currentColor");
        svg.setAttribute("aria-hidden", "true");

        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("d", d);

        svg.appendChild(path);
        a.appendChild(svg);
        return a;
    });
}

function renderSocials() {
    document.querySelectorAll("[data-socials]").forEach(box => {
        box.textContent = "";
        box.append(...socialLinks());
    });
}

/* ===== ШАПКА ===== */
function renderAccount() {
    const box = document.getElementById("account");
    if (!box) return;
    box.textContent = "";
    box.append(...socialLinks());

    if (currentUser) {
        const name = document.createElement("span");
        name.className = "nick";
        name.textContent = Auth.nick();
        const out = document.createElement("button");
        out.type = "button";
        out.textContent = "Выйти";
        out.addEventListener("click", async () => {
            await Auth.logout();
            toast("Ты вышел из аккаунта.");
        });
        box.append(name, out);
    } else {
        const login = document.createElement("button");
        login.type = "button";
        login.className = "register";
        login.textContent = "Войти";
        login.addEventListener("click", () => openModal("login"));
        box.append(login);
    }
}

/* ===== ОКНО СТАТУСА (ПОДТВЕРЖДЕНИЕ ПОЧТЫ) ===== */
let noticeModal;
function openNotice(title, text, isError = false) {
    if (!noticeModal) {
        noticeModal = document.createElement("div");
        noticeModal.className = "modal";
        noticeModal.innerHTML = `
            <div class="modal-box notice-box" role="alertdialog" aria-modal="true" aria-labelledby="notice-title">
                <button class="modal-close" type="button" aria-label="Закрыть">×</button>
                <h3 class="notice-title" id="notice-title"></h3>
                <p class="notice-text"></p>
                <div class="notice-actions">
                    <button type="button" class="register" id="notice-ok">Понятно</button>
                    <button type="button" id="notice-login" hidden>Войти</button>
                </div>
            </div>`;
        document.body.appendChild(noticeModal);

        const close = () => noticeModal.classList.remove("open");
        noticeModal.querySelector(".modal-close").addEventListener("click", close);
        noticeModal.querySelector("#notice-ok").addEventListener("click", close);
        noticeModal.querySelector("#notice-login").addEventListener("click", () => {
            close();
            openModal("login");
        });
        noticeModal.addEventListener("click", e => {
            if (e.target === noticeModal) close();
        });
        document.addEventListener("keydown", e => {
            if (e.key === "Escape" && noticeModal.classList.contains("open")) close();
        });
    }

    const titleEl = noticeModal.querySelector("#notice-title");
    titleEl.textContent = title;
    titleEl.classList.toggle("is-error", isError);
    noticeModal.querySelector(".notice-text").textContent = text;
    noticeModal.querySelector("#notice-login").hidden = Boolean(currentUser);
    noticeModal.classList.add("open");
    noticeModal.querySelector("#notice-ok").focus();
}

async function handleAuthRedirect() {
    const errCode = INITIAL_HASH.get("error_code") || INITIAL_SEARCH.get("error_code");
    const err = INITIAL_HASH.get("error") || INITIAL_SEARCH.get("error");
    const errDesc = INITIAL_HASH.get("error_description") || INITIAL_SEARCH.get("error_description");
    const type = INITIAL_HASH.get("type");
    const confirmed = INITIAL_SEARCH.get("confirmed") === "1" || type === "signup" || type === "email";

    if (!err && !errCode && !confirmed) return;

    // Даём Supabase время обработать токен из адреса (если он есть)
    if (sb && (INITIAL_HASH.has("access_token") || INITIAL_SEARCH.has("code"))) {
        try {
            const { data } = await sb.auth.getSession();
            if (data && data.session) {
                currentUser = data.session.user;
                renderAccount();
            }
        } catch {}
    }

    // Убираем служебные параметры из адресной строки, чтобы при обновлении окно не всплывало повторно
    if (window.history && window.history.replaceState) {
        window.history.replaceState(null, "", window.location.pathname);
    }

    if (err || errCode) {
        let text = "Не удалось подтвердить почту.";
        if (errCode === "otp_expired") {
            text = "Ссылка подтверждения устарела или уже использована. Если почта уже подтверждена — просто попробуй войти.";
        } else if (errDesc) {
            text += " (" + errDesc.replace(/\+/g, " ") + ")";
        }
        openNotice("Ошибка подтверждения", text, true);
    } else if (confirmed) {
        openNotice(
            "Почта подтверждена!",
            "Твой аккаунт AstralZone успешно активирован. Теперь можно закрыть эту вкладку или войти на сайте и в лаунчере."
        );
    }
}

/* ===== ОКНО ВХОДА / РЕГИСТРАЦИИ ===== */
let modal, lastFocus;

function buildModal() {
    modal = document.createElement("div");
    modal.className = "modal";
    modal.innerHTML = `
        <div class="modal-box" role="dialog" aria-modal="true" aria-label="Аккаунт">
            <button class="modal-close" type="button" aria-label="Закрыть">×</button>

            <form class="form" id="login-form" novalidate>
                <h3>Вход</h3>
                <label>Почта или ник
                    <input name="login" autocomplete="username" placeholder="you@example.com или Steve_2026.">
                </label>
                <label>Пароль
                    <span class="pass">
                        <input name="password" type="password" autocomplete="current-password">
                        <button type="button" class="eye" aria-label="Показать пароль">Показать</button>
                    </span>
                </label>

                <p class="form-error" role="alert"></p>

                <div class="login-row">
                    <button type="submit" class="register">Войти</button>

                    <button type="button" class="link-btn" id="other-ways-toggle">
                        Другой способ входа
                    </button>

                    <button type="button" class="forgot" id="forgot">
                        Забыл пароль?
                    </button>
                </div>

                <div class="alt-row">
                    <div class="other-ways" id="other-ways" hidden></div>
                    <p class="switch-row">
                        Нет аккаунта?
                        <button type="button" data-go="register">Зарегистрироваться</button>
                    </p>
                </div>
            </form>

            <form class="form" id="register-form" novalidate hidden>
                <h3>Регистрация</h3>
                <label>Игровой ник
                    <input name="nick" autocomplete="username" maxlength="16" placeholder="Steve_2026">
                </label>
                <label>Почта
                    <input name="email" type="email" autocomplete="email" placeholder="you@example.com">
                </label>
                <label>Пароль
                    <span class="pass">
                        <input name="password" type="password" autocomplete="new-password" placeholder="Не короче 8 символов">
                        <button type="button" class="eye" aria-label="Показать пароль">Показать</button>
                    </span>
                </label>
                <label>Повтори пароль
                    <input name="password2" type="password" autocomplete="new-password">
                </label>
                <button type="button" class="gen" id="gen">Придумать надёжный пароль</button>
                <p class="form-note" role="status"></p>
                <p class="form-error" role="alert"></p>
                <button type="submit" class="register">Создать аккаунт</button>
                <p class="switch-row">Уже есть аккаунт? <button type="button" data-go="login">Войти</button></p>
            </form>
        </div>`;
    document.body.appendChild(modal);

    // Окно НЕ закрывается кликом по фону: только крестик или Esc (если ничего не набрано)
    modal.querySelector(".modal-close").addEventListener("click", closeModal);
    document.addEventListener("keydown", e => {
        if (e.key === "Escape" && modal.classList.contains("open") && !hasTyped()) closeModal();
    });

    modal.querySelectorAll("[data-go]").forEach(b =>
        b.addEventListener("click", () => switchTab(b.dataset.go)));

    modal.querySelectorAll(".eye").forEach(btn => btn.addEventListener("click", () => {
        const input = btn.parentElement.querySelector("input");
        const show = input.type === "password";
        input.type = show ? "text" : "password";
        btn.textContent = show ? "Скрыть" : "Показать";
        btn.setAttribute("aria-label", show ? "Скрыть пароль" : "Показать пароль");
    }));

    modal.querySelector("#forgot").addEventListener("click", () => {
        closeModal();
        toast("Напиши нам через форму на странице «Поддержка», мы поможем восстановить доступ.");
    });
    modal.querySelector("#gen").addEventListener("click", generatePassword);

    const ways = modal.querySelector("#other-ways");
    for (const p of OAUTH_PROVIDERS) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "oauth " + p.id;
        b.title = "Войти через " + p.name;
        b.setAttribute("aria-label", "Войти через " + p.name);
        b.innerHTML = AUTH_ICONS[p.id];
        b.addEventListener("click", () => loginWithProvider(p.id));
        ways.appendChild(b);
    }
    modal.querySelector("#other-ways-toggle").addEventListener("click", () => {
        ways.hidden = !ways.hidden;
    });
    modal.querySelector("#login-form").addEventListener("submit", onLogin);
    modal.querySelector("#register-form").addEventListener("submit", onRegister);
}

function hasTyped() {
    return Array.from(modal.querySelectorAll("input")).some(i => i.value.trim() !== "");
}

function switchTab(tab) {
    modal.querySelector("#login-form").hidden = tab !== "login";
    modal.querySelector("#register-form").hidden = tab !== "register";
    modal.querySelectorAll(".form-error, .form-note").forEach(p => p.textContent = "");
    const first = modal.querySelector(`#${tab}-form input`);
    if (first) first.focus();
}

function openModal(tab) {
    if (!modal) buildModal();
    lastFocus = document.activeElement;
    modal.classList.add("open");
    switchTab(tab);
}

function closeModal() {
    modal.classList.remove("open");
    if (lastFocus) lastFocus.focus();
}

function showError(form, text) {
    form.querySelector(".form-error").textContent = text;
}

function showNote(form, text) {
    const el = form.querySelector(".form-note");
    if (el) el.textContent = text;
}

async function withBusy(form, action) {
    const btn = form.querySelector('button[type="submit"]');
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Подожди…";
    try { return await action(); }
    finally { btn.disabled = false; btn.textContent = label; }
}

async function generatePassword() {
    const chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const bytes = new Uint32Array(14);
    crypto.getRandomValues(bytes);
    const pass = Array.from(bytes, b => chars[b % chars.length]).join("");
    const f = modal.querySelector("#register-form");
    f.password.value = pass;
    f.password2.value = pass;
    f.password.type = "text";
    const eye = f.querySelector(".eye");
    eye.textContent = "Скрыть";
    eye.setAttribute("aria-label", "Скрыть пароль");
    showError(f, "");

    let copied = false;
    if (navigator.clipboard && navigator.clipboard.writeText) {
        try {
            await navigator.clipboard.writeText(pass);
            copied = true;
        } catch {}
    }
    showNote(
        f,
        copied
            ? "Пароль создан и скопирован в буфер обмена. Обязательно сохрани его."
            : "Пароль создан. Обязательно запиши его: он понадобится для входа."
    );
}

async function onLogin(e) {
    e.preventDefault();
    const f = e.target;
    const login = f.login.value.trim();
    const pass = f.password.value;
    if (!login || !pass) return showError(f, "Введи почту и пароль.");

    const res = await withBusy(f, () => Auth.login(login, pass));
    if (res.error) return showError(f, res.error);

    f.reset();
    closeModal();
    toast("С возвращением!");
}

async function loginWithProvider(provider) {
    if (!sb) return toast(NO_CONNECTION);
    const { error } = await sb.auth.signInWithOAuth({
        provider,
        options: { redirectTo: window.location.origin + window.location.pathname }
    });
    if (error) toast(humanError(error));
}

async function onRegister(e) {
    e.preventDefault();
    const f = e.target;
    const nick = f.nick.value.trim();
    const email = f.email.value.trim();
    const pass = f.password.value;
    showNote(f, "");

    if (!NICK_RE.test(nick))
        return showError(f, "Ник: 3–16 символов, только латиница, цифры и «_».");
    if (!EMAIL_RE.test(email))
        return showError(f, "Введи правильную почту, например you@example.com.");
    if (pass.length < 8)
        return showError(f, "Пароль должен быть не короче 8 символов.");
    if (pass !== f.password2.value)
        return showError(f, "Пароли не совпадают.");

    const res = await withBusy(f, () => Auth.register(nick, email, pass));
    if (res.error) return showError(f, res.error);

    f.reset();
    closeModal();
    if (res.needsConfirm)
        toast("Почти готово! Мы отправили письмо на " + email + ". Перейди по ссылке в нём, чтобы подтвердить аккаунт.");
    else
        toast("Аккаунт создан. Добро пожаловать, " + nick + "!");
}

/* ===== НОВОСТИ ИЗ БАЗЫ ===== */
function formatDate(iso) {
    const d = new Date(iso);
    return isNaN(d) ? "" : d.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
}

function newsMessage(list, text) {
    list.textContent = "";
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = text;
    list.appendChild(p);
}

async function loadNews(list) {
    if (!sb) return newsMessage(list, NO_CONNECTION);
    const { data, error } = await sb
        .from("news")
        .select("id,title,body,published_at")
        .order("published_at", { ascending: false })
        .limit(30);

    if (error) {
        console.error("Новости:", error);
        if (!list.querySelector("article")) newsMessage(list, "Не удалось загрузить новости. Попробуй позже.");
        return;
    }
    if (!data.length) return newsMessage(list, "Новостей пока нет.");

    list.textContent = "";
    for (const n of data) {
        const card = document.createElement("article");
        card.className = "card";
        const time = document.createElement("time");
        time.dateTime = n.published_at;
        time.textContent = formatDate(n.published_at);
        const h = document.createElement("h3");
        h.textContent = n.title;
        const p = document.createElement("p");
        p.textContent = n.body;
        card.append(time, h, p);
        list.appendChild(card);
    }
}

function initNews() {
    const list = document.getElementById("news-list");
    if (!list) return;
    loadNews(list);
    setInterval(() => loadNews(list), 5 * 60 * 1000);
}

/* ===== СТРАНИЦЫ ===== */
function markCurrentPage() {
    const page = location.pathname.split("/").pop() || "index.html";
    document.querySelectorAll("nav a").forEach(a => {
        if (a.getAttribute("href") === page) a.setAttribute("aria-current", "page");
    });
}

const DOWNLOAD_URL = "https://github.com/ratmirratmir398-stack/astralzone-modpack/releases/latest/download/AstralZoneSetup.exe";

function startLauncherDownload() {
    const a = document.createElement("a");
    a.href = DOWNLOAD_URL;
    a.download = "AstralZoneSetup.exe";
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast("Загрузка лаунчера началась!");
}

function initDownload() {
    const btn = document.getElementById("download-btn");
    const modal = document.getElementById("downloadWarningModal");
    const confirmBtn = document.getElementById("confirmDownloadBtn");
    if (!btn) return;

    // Если на странице нет модального окна — качаем сразу
    if (!modal || !confirmBtn) {
        btn.addEventListener("click", startLauncherDownload);
        return;
    }

    const close = () => { modal.hidden = true; };

    btn.addEventListener("click", () => {
        modal.hidden = false;
    });

    confirmBtn.addEventListener("click", () => {
        close();
        startLauncherDownload();
    });

    modal.querySelectorAll("[data-close-modal]").forEach(el => {
        el.addEventListener("click", close);
    });

    document.addEventListener("keydown", e => {
        if (e.key === "Escape" && !modal.hidden) close();
    });
}

function initSupportForm() {
    const form = document.getElementById("support-form");
    if (!form) return;
    form.addEventListener("submit", async e => {
        e.preventDefault();
        const email = form.email.value.trim();
        const message = form.message.value.trim();

        if (!EMAIL_RE.test(email))
            return showError(form, "Введи правильную почту, чтобы мы могли ответить.");
        if (message.length < 10)
            return showError(form, "Опиши проблему подробнее, хотя бы в 10 символах.");

        const err = await withBusy(form, () =>
            saveSupportMessage({ topic: form.topic.value, email, message }));
        if (err) return showError(form, err);

        showError(form, "");
        form.reset();
        toast("Сообщение отправлено. Мы ответим на твою почту.");
    });
}

document.addEventListener("DOMContentLoaded", () => {
    renderAccount();
    renderSocials();
    markCurrentPage();
    initDownload();
    initSupportForm();
    initNews();
    handleAuthRedirect();
});
