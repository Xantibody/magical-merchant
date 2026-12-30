import { render, cleanup } from "@solidjs/testing-library";
import { page } from "vitest/browser";
import { describe, it, expect, afterEach } from "vitest";
import Icon from "./Icon";

function query<T extends Element = Element>(root: ParentNode, selector: string): T {
  const found = root.querySelector<T>(selector);
  if (!found) {
    throw new Error(`expected ${selector} to render`);
  }
  return found;
}

describe("Icon", () => {
  afterEach(() => cleanup());

  it("applies the size prop to the SVG", async () => {
    const { baseElement } = render(() => <Icon name="x" size={16} />);
    const screen = page.elementLocator(baseElement);

    await expect.element(screen.locator(".icon svg")).toBeInTheDocument();
    const svg = query(baseElement, ".icon svg");
    expect(svg.getAttribute("width")).toBe("16px");
    expect(svg.getAttribute("height")).toBe("16px");
  });

  it("reserves the icon box before the SVG arrives", () => {
    // The SVG arrives late through a dynamic import. If the span is 0px until then, the
    // layout around it grows the moment it arrives and the whole screen shifts. This was
    // the main source of CLS at startup.
    const { baseElement } = render(() => <Icon name="table" size={18} />);
    const span = query<HTMLSpanElement>(baseElement, ".icon");
    expect(span.style.width).toBe("18px");
    expect(span.style.height).toBe("18px");
  });

  // A sheet rises with its foot drawn, not with a row of empty boxes that fill in after it
  it("draws a mark of the foot at once", () => {
    const { baseElement } = render(() => <Icon name="trash" />);

    expect(baseElement.querySelector(".icon svg")).not.toBeNull();
  });

  it("reserves the default 24px box when no size is given", () => {
    const { baseElement } = render(() => <Icon name="caret-down" />);
    const span = query<HTMLSpanElement>(baseElement, ".icon");
    expect(span.style.width).toBe("24px");
    expect(span.style.height).toBe("24px");
  });

  it("renders correctly on second render with the same icon name", async () => {
    const { baseElement: first } = render(() => <Icon name="x" />);
    const screen1 = page.elementLocator(first);
    await expect.element(screen1.locator(".icon svg")).toBeInTheDocument();
    cleanup();

    const { baseElement: second } = render(() => <Icon name="x" />);
    const screen2 = page.elementLocator(second);
    await expect.element(screen2.locator(".icon svg")).toBeInTheDocument();
  });
});
