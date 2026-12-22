export interface ConfirmModalOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

let modalSeq = 0;
let activeCleanup: (() => void) | null = null;

export function showConfirmModal(options: ConfirmModalOptions): Promise<boolean> {
  // Close any previous orphan confirm modal before opening a new one
  activeCleanup?.();

  return new Promise((resolve) => {
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const prevOverflow = document.body.style.overflow;
    const seq = ++modalSeq;
    const titleId = `modal-title-${seq}`;
    const bodyId = `modal-body-${seq}`;

    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop";
    backdrop.setAttribute("role", "dialog");
    backdrop.setAttribute("aria-modal", "true");
    backdrop.setAttribute("aria-labelledby", titleId);
    backdrop.setAttribute("aria-describedby", bodyId);

    const dialog = document.createElement("div");
    dialog.className = "modal-dialog fade-in";

    const title = document.createElement("h3");
    title.id = titleId;
    title.className = "modal-title";
    title.textContent = options.title;

    const body = document.createElement("p");
    body.id = bodyId;
    body.className = "modal-body";
    body.textContent = options.message;

    const actions = document.createElement("div");
    actions.className = "modal-actions";

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-secondary";
    cancelBtn.textContent = options.cancelLabel ?? "Batal";

    const confirmBtn = document.createElement("button");
    confirmBtn.type = "button";
    confirmBtn.className = options.danger ? "btn btn-danger" : "btn btn-primary";
    confirmBtn.textContent = options.confirmLabel ?? "Lanjutkan";

    const focusables = [cancelBtn, confirmBtn];
    let closed = false;

    const cleanup = (result: boolean): void => {
      if (closed) {
        return;
      }
      closed = true;
      if (activeCleanup === cancelOnExternalClose) {
        activeCleanup = null;
      }
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("hashchange", cancelOnExternalClose);
      document.body.style.overflow = prevOverflow;
      backdrop.remove();
      if (previouslyFocused?.isConnected) {
        previouslyFocused.focus();
      }
      resolve(result);
    };

    const cancelOnExternalClose = (): void => cleanup(false);
    activeCleanup = cancelOnExternalClose;

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        cleanup(false);
        return;
      }

      if (event.key === "Tab") {
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    cancelBtn.addEventListener("click", () => cleanup(false));
    confirmBtn.addEventListener("click", () => cleanup(true));
    backdrop.addEventListener("click", (event) => {
      if (event.target === backdrop) {
        cleanup(false);
      }
    });

    actions.append(cancelBtn, confirmBtn);
    dialog.append(title, body, actions);
    backdrop.appendChild(dialog);
    document.body.style.overflow = "hidden";
    document.body.appendChild(backdrop);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("hashchange", cancelOnExternalClose);

    // Focus the safe cancel button on destructive confirmations to prevent accidental Enter/Space
    if (options.danger) {
      cancelBtn.focus();
    } else {
      confirmBtn.focus();
    }
  });
}
