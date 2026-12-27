import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import TemplatePreview from "./TemplatePreview";

describe("TemplatePreview", () => {
  afterEach(() => {
    cleanup();
  });

  // The body is being written beside it, so a second # has to be seen as it is typed
  it("follows a heading from one level to the next", () => {
    const [body, setBody] = createSignal("# Plan");
    render(() => (
      <TemplatePreview title="Daily" body={body()} tags={[]} templateName={undefined} notes={[]} />
    ));
    expect(screen.getByRole("heading", { level: 1, name: "Plan" })).toBeDefined();

    setBody("## Plan");
    flush();

    expect(screen.getByRole("heading", { level: 2, name: "Plan" })).toBeDefined();
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
  });
});
