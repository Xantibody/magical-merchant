import { createDeferred, omit } from "solid-js";
import type { JSX } from "@solidjs/web";
import { iconSvg, loadIcon } from "../lib/icons";
import type { IconName } from "../lib/icons";

interface IconProps extends JSX.HTMLAttributes<HTMLSpanElement> {
  name: IconName;
  size?: number;
}

export default function Icon(props: IconProps): JSX.Element {
  const rest = omit(props, "name", "size");
  const size = (): string => `${props.size ?? 24}px`;
  // Deferred, so that a control changing its icon changes at once and the picture follows
  const fetched = createDeferred(() => iconSvg(props.name) ?? loadIcon(props.name), {
    loadingValue: "",
  });
  const svg = (): string => iconSvg(props.name) ?? fetched();

  return (
    <span
      class="icon"
      // Reserve the box before the SVG arrives by dynamic import. Left as a 0px empty span,
      // whatever holds it would grow the moment it lands and shake the whole screen
      style={{
        display: "inline-flex",
        "line-height": 0,
        width: size(),
        height: size(),
      }}
      innerHTML={svg().replace("<svg ", `<svg width="${size()}" height="${size()}" `)}
      {...rest}
    />
  );
}
