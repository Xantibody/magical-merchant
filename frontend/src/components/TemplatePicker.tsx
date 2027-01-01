import { createMemo, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import FootSheet from "./FootSheet";
import PickRows from "./PickRows";
import { typedInvoke } from "../lib/commands";
import type { Template } from "../lib/commands";
import { t } from "../lib/i18n";
import type { PickRow } from "../lib/pick";

interface TemplatePickerProps {
  lift?: number;
  onPick: (template: Template) => void;
  onManage: () => void;
  onClose: () => void;
}

/** The templates, on the same sheet whichever screen "from a template" was pressed on. */
export default function TemplatePicker(props: TemplatePickerProps): JSX.Element {
  // Undefined until they are read: a sheet drawn before that would rise twice
  const templates = createMemo<Template[] | undefined>(
    async () => {
      try {
        return await typedInvoke("list_templates");
      } catch {
        return [];
      }
    },
    { loadingValue: undefined },
  );
  const rows = (list: Template[]): PickRow[] =>
    list.map((template) => ({
      id: template.filename,
      label: template.name,
      run: () => props.onPick(template),
    }));

  return (
    <Show when={templates()}>
      {(list) => (
        <FootSheet
          label={t().make.fromTemplate}
          lift={props.lift}
          onClose={() => props.onClose()}
          words={[{ id: "manage", label: t().templates.manage, run: () => props.onManage() }]}
        >
          <Show when={list().length > 0} fallback={<p class="sheet-line">{t().templates.empty}</p>}>
            <PickRows rows={rows(list())} />
          </Show>
        </FootSheet>
      )}
    </Show>
  );
}
