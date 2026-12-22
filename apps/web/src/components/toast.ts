export type ToastKind = "info" | "pending" | "success" | "error";

export interface ToastOptions {
  kind: ToastKind;
  message: string;
  linkUrl?: string | null;
  linkLabel?: string;
  durationMs?: number;
}

let containerEl: HTMLElement | null = null;
let toastCounter = 0;
const MAX_VISIBLE_TOASTS = 4;

function ensureToastContainer(): HTMLElement {
  if (containerEl && document.body.contains(containerEl)) {
    return containerEl;
  }

  const el = document.createElement("div");
  el.className = "toast-stack";
  el.setAttribute("aria-live", "polite");
  el.setAttribute("aria-atomic", "false");
  document.body.appendChild(el);
  containerEl = el;
  return el;
}

function renderToastContent(el: HTMLElement, options: ToastOptions, onDismiss: () => void): void {
  el.className = `toast-item is-${options.kind}`;
  el.setAttribute("role", options.kind === "error" ? "alert" : "status");
  el.replaceChildren();

  const body = document.createElement("div");
  const text = document.createElement("div");
  text.textContent = options.message;
  body.appendChild(text);

  if (options.linkUrl) {
    const link = document.createElement("a");
    link.className = "toast-link";
    link.href = options.linkUrl;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = options.linkLabel ?? "Lihat transaksi di Etherscan ↗";
    body.appendChild(link);
  }

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "toast-close";
  closeBtn.setAttribute("aria-label", "Tutup notifikasi");
  closeBtn.textContent = "×";
  closeBtn.addEventListener("click", onDismiss);

  el.append(body, closeBtn);
}

export interface ToastHandle {
  update(options: ToastOptions): void;
  dismiss(): void;
}

export function showToast(options: ToastOptions): ToastHandle {
  const stack = ensureToastContainer();
  const id = `toast-${++toastCounter}`;
  const el = document.createElement("div");
  el.id = id;
  el.setAttribute("role", "status");

  let timer: number | undefined;

  const dismiss = (): void => {
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timer = undefined;
    }
    el.remove();
  };

  const scheduleAutoDismiss = (opts: ToastOptions): void => {
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timer = undefined;
    }
    if (opts.kind === "pending") {
      return;
    }
    const ms = opts.durationMs ?? (opts.kind === "error" ? 6500 : 4500);
    if (ms > 0) {
      timer = window.setTimeout(dismiss, ms);
    }
  };

  renderToastContent(el, options, dismiss);
  // Keep stack compact by evicting the oldest non-pending toast when capacity is exceeded
  while (stack.children.length >= MAX_VISIBLE_TOASTS) {
    const oldestNonPending = Array.from(stack.children).find(
      (child) => !child.classList.contains("is-pending"),
    );
    (oldestNonPending ?? stack.firstElementChild)?.remove();
  }
  stack.appendChild(el);
  scheduleAutoDismiss(options);

  return {
    update(nextOptions: ToastOptions): void {
      if (!el.isConnected) {
        stack.appendChild(el);
      }
      renderToastContent(el, nextOptions, dismiss);
      scheduleAutoDismiss(nextOptions);
    },
    dismiss,
  };
}
