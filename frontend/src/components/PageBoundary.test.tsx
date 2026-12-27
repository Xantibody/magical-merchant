import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { memoryHistory, useNavigate } from "@solidjs/router";
import { createMemo, createSignal } from "solid-js";
import type { JSX } from "@solidjs/web";
import { t } from "../lib/i18n";
import { landed } from "../test-landing";
import { TestRouter } from "../test-router";
import PageBoundary from "./PageBoundary";

const read = vi.fn<() => Promise<string>>();

function Reading(): JSX.Element {
  const line = createMemo(() => read());
  return <p>{line()}</p>;
}

/** What stands around the page and has to go on when the page cannot. */
function Chrome(props: { children?: JSX.Element }): JSX.Element {
  const navigate = useNavigate();
  const [pressed, setPressed] = createSignal(0);
  return (
    <>
      <button type="button" onClick={() => navigate("/other")}>
        other
      </button>
      <button type="button" onClick={() => setPressed((count) => count + 1)}>
        pressed {pressed()}
      </button>
      <PageBoundary>{props.children}</PageBoundary>
    </>
  );
}

function open(): void {
  render(() => (
    <TestRouter
      history={memoryHistory("/")}
      screens={{ "/": Reading, "/other": () => <p>the other page</p> }}
      root={Chrome}
    />
  ));
}

describe("PageBoundary", () => {
  beforeEach(() => {
    read.mockReset();
  });
  afterEach(() => {
    cleanup();
  });

  it("shows the page when nothing is wrong", async () => {
    read.mockResolvedValue("a line");
    open();
    await landed();

    expect(screen.getByText("a line")).toBeDefined();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says why a page could not be opened, and leaves what stands around it working", async () => {
    read.mockRejectedValue("disk gone");
    open();
    await landed();

    expect(screen.getByRole("alert").textContent).toContain("disk gone");

    fireEvent.click(screen.getByRole("button", { name: "pressed 0" }));
    expect(screen.getByRole("button", { name: "pressed 1" })).toBeDefined();
  });

  it("reads again when asked", async () => {
    read.mockRejectedValueOnce("disk gone").mockResolvedValueOnce("a line");
    open();
    await landed();

    fireEvent.click(screen.getByRole("button", { name: t().common.retry }));
    await landed();

    expect(screen.getByText("a line")).toBeDefined();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("gives way to the next page", async () => {
    read.mockRejectedValue("disk gone");
    open();
    await landed();

    fireEvent.click(screen.getByRole("button", { name: "other" }));
    await landed();

    expect(screen.getByText("the other page")).toBeDefined();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
