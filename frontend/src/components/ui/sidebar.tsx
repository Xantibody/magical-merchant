/*
 * The sidebar of Solid UI (https://www.solid-ui.com, its "nova" style): the parts this app draws,
 * with their classes. Another component is copied here the same way, and restyled in its classes.
 * MIT, its notice in the LICENSE beside this file.
 *
 * AIDEV-NOTE: what is left out is @ui-sdk/solid under it (Drawer, Dialog, Tooltip) and cn/cva. The
 * drawer alone is 64 KB gzip on top of the 37 KB the app loads at startup, and it makes all that is
 * behind it inert, while a sheet of this app has to rise over the column.
 */

import { omit } from "solid-js";
import type { JSX } from "@solidjs/web";

type Div = JSX.HTMLAttributes<HTMLDivElement>;

/** The column itself. Where it stands and how it comes is `class`'s. */
export function Sidebar(props: JSX.HTMLAttributes<HTMLElement>): JSX.Element {
  return (
    <nav
      {...omit(props, "class")}
      data-slot="sidebar"
      class={[
        "flex w-(--sidebar-width) flex-col bg-sidebar text-sidebar-foreground outline-none",
        props.class,
      ]}
    />
  );
}

export function SidebarHeader(props: Div): JSX.Element {
  return (
    <div
      {...omit(props, "class")}
      data-slot="sidebar-header"
      class={["flex flex-col p-2", props.class]}
    />
  );
}

export function SidebarContent(props: Div): JSX.Element {
  return (
    <div
      {...omit(props, "class")}
      data-slot="sidebar-content"
      class={["flex min-h-0 flex-1 flex-col overflow-auto px-2", props.class]}
    />
  );
}

export function SidebarFooter(props: Div): JSX.Element {
  return (
    <div
      {...omit(props, "class")}
      data-slot="sidebar-footer"
      class={["flex flex-col p-2", props.class]}
    />
  );
}

export function SidebarMenu(props: JSX.HTMLAttributes<HTMLUListElement>): JSX.Element {
  return (
    <ul
      {...omit(props, "class")}
      data-slot="sidebar-menu"
      class={["m-0 flex w-full min-w-0 list-none flex-col p-0", props.class]}
    />
  );
}

export function SidebarMenuItem(props: JSX.LiHTMLAttributes<HTMLLIElement>): JSX.Element {
  return (
    <li {...omit(props, "class")} data-slot="sidebar-menu-item" class={["m-0 p-0", props.class]} />
  );
}

interface MenuButtonProps extends JSX.ButtonHTMLAttributes<HTMLButtonElement> {
  isActive?: boolean;
}

/** A row: 44px high for a finger, 32px for a pointer. */
export function SidebarMenuButton(props: MenuButtonProps): JSX.Element {
  return (
    <button
      type="button"
      {...omit(props, "class", "isActive")}
      data-slot="sidebar-menu-button"
      data-active={props.isActive ? "true" : undefined}
      class={[
        "flex min-h-11 w-full cursor-pointer items-baseline gap-2 rounded-md border-none bg-transparent px-2 py-2.5 text-left text-base text-inherit",
        "hover:bg-sidebar-accent focus-visible:-outline-offset-2 active:bg-sidebar-accent data-active:bg-sidebar-accent",
        "md:min-h-8 md:py-1.5 md:text-sm",
        props.class,
      ]}
    />
  );
}

/** What is said of a row, at its right edge. */
export function SidebarMenuBadge(props: JSX.HTMLAttributes<HTMLSpanElement>): JSX.Element {
  return (
    <span
      {...omit(props, "class")}
      data-slot="sidebar-menu-badge"
      class={["ml-auto flex-none text-xs text-muted-foreground", props.class]}
    />
  );
}

export function SidebarInput(props: JSX.InputHTMLAttributes<HTMLInputElement>): JSX.Element {
  return (
    <input
      {...omit(props, "class")}
      data-slot="sidebar-input"
      class={[
        "h-11 w-full min-w-0 appearance-none border-none bg-transparent p-0 text-base text-inherit outline-none placeholder:text-muted-foreground md:h-8 md:text-sm",
        props.class,
      ]}
    />
  );
}
