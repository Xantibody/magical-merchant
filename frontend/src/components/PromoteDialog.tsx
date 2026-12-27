import { onSettled, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import Icon from "./Icon";
import type { IconName } from "./Icon";
import "../styles/promote-dialog.css";

interface ConfirmationProps {
  icon: IconName;
  title: string;
  /** What is gained, then what it costs. A `<strong>` in it is drawn a little darker. */
  body: JSX.Element;
  yes: string;
  no: string;
  onClose: () => void;
  onConfirm: () => void;
}

/** The browser's own modal: what is behind it is inert, and the focus goes back on the way out. */
function Confirmation(props: ConfirmationProps): JSX.Element {
  let dialog: HTMLDialogElement | undefined;
  let confirm: HTMLButtonElement | undefined;

  onSettled(() => {
    dialog?.showModal();
    // The press that confirms is the one offered first. The words above already said what it costs
    confirm?.focus();
    return () => dialog?.close();
  });

  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/click-events-have-key-events -- the press is on the backdrop; Escape is the key for it
    <dialog
      ref={dialog}
      class="promote-dialog-anchor"
      aria-labelledby="promote-dialog-title"
      aria-describedby="promote-dialog-body"
      onClose={() => props.onClose()}
      onClick={(e) => {
        // The box inside fills the dialog, so a press on the dialog itself is on its backdrop
        if (e.target === e.currentTarget) {
          props.onClose();
        }
      }}
    >
      <div class="promote-dialog">
        <h2 id="promote-dialog-title" class="promote-dialog-title">
          <Icon name={props.icon} size={18} />
          {props.title}
        </h2>
        <p id="promote-dialog-body" class="promote-dialog-body">
          {props.body}
        </p>
        <div class="promote-dialog-buttons">
          <button type="button" class="button-secondary" onClick={() => props.onClose()}>
            {props.no}
          </button>
          <button
            type="button"
            class="button-primary"
            ref={confirm}
            onClick={() => props.onConfirm()}
          >
            {props.yes}
          </button>
        </div>
      </div>
    </dialog>
  );
}

/**
 * The step put before a record grows into the next surface (Scrawl -> Note, Note -> Codex).
 * Every other action is undone from a toast, but these make a new thing and move you to it.
 * It is modal: a focus that could wander back into the body would let a stray Enter decide it.
 */
export default function PromoteDialog(props: ConfirmationProps & { open: boolean }): JSX.Element {
  return (
    <Show when={props.open}>
      <Confirmation
        icon={props.icon}
        title={props.title}
        body={props.body}
        yes={props.yes}
        no={props.no}
        onClose={props.onClose}
        onConfirm={props.onConfirm}
      />
    </Show>
  );
}
