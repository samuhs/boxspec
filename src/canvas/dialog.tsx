import { useId, type ReactNode } from "react";

interface Props {
  title: string;
  className?: string;
  /** Closed in any way, also with Escape. The browser gives the keyboard back to what had it. */
  onClose: () => void;
  children: ReactNode;
}

/** It opens when it is put on the page, over everything else. */
export function Dialog({ title, className, onClose, children }: Props) {
  const id = useId();
  return (
    <dialog
      ref={(dialog) => {
        if (dialog && !dialog.open) dialog.showModal();
      }}
      className={className}
      aria-labelledby={id}
      onClose={onClose}
    >
      <h2 id={id}>{title}</h2>
      {children}
    </dialog>
  );
}

/** At the top, because the dialog opens where the keyboard goes. */
export function CloseDialog() {
  return (
    <button type="button" className="close-dialog" onClick={(event) => event.currentTarget.closest("dialog")!.close()}>
      Close
    </button>
  );
}
