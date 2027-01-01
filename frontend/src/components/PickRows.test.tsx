import { describe, it, expect, afterEach, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import PickRows from "./PickRows";

const nothing = (): void => {
  // Stands in for a press that is not under test
};

describe("PickRows", () => {
  afterEach(cleanup);

  it("says a word, and what belongs to it after it", () => {
    render(() => (
      <PickRows
        rows={[
          { id: "note", label: "Note", here: true, run: nothing },
          { id: "map", label: "マップ", on: true, run: nothing },
          { id: "version", label: "版 2", aside: "8/13 木", run: nothing },
        ]}
      />
    ));

    expect(screen.getAllByRole("button").map((row) => row.textContent)).toStrictEqual([
      "Note",
      "マップ オン",
      "版 2 8/13 木",
    ]);
    expect(screen.getByRole("button", { name: "Note" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("button", { name: /^マップ/u }).getAttribute("aria-pressed")).toBe(
      "true",
    );
  });

  // The same column that says which kind a record is, so a value is read down one line
  it("stands what a switch is set to in the column at the right", async () => {
    await import("../index.css");
    render(() => (
      <div data-testid="column" style={{ width: "350px" }}>
        <PickRows
          rows={[
            { id: "map", label: "マップ", on: true, run: nothing },
            { id: "paper", label: "紙だけ", on: false, run: nothing },
          ]}
        />
      </div>
    ));
    const column = screen.getByTestId("column").getBoundingClientRect();
    const sides = [...document.querySelectorAll(".row-side")];

    expect(sides.map((side) => side.textContent)).toStrictEqual(["オン"]);
    expect(sides[0].getBoundingClientRect().left).toBe(column.right - 48);
  });

  // The hold is not explained until it is needed: a press too short to count says it
  it("runs a held row only once it has been held, and says so after a short press", async () => {
    const run = vi.fn<() => void>();
    render(() => (
      <PickRows
        rows={[{ id: "delete", label: "削除", tone: "danger", hold: "押し続けて削除", run }]}
      />
    ));
    const row = screen.getByRole("button", { name: /^削除/u });
    const press = (type: string): void => {
      fireEvent(row, new PointerEvent(type, { pointerType: "mouse", bubbles: true }));
    };
    expect(row.textContent).toBe("削除");

    press("pointerdown");
    await waitFor(() =>
      expect(row.querySelector<HTMLElement>(".hold-button-fill")?.style.transform).not.toBe(
        "scaleX(0)",
      ),
    );
    press("pointerup");

    await waitFor(() => expect(row.textContent).toBe("押し続けて削除"));
    expect(run).not.toHaveBeenCalled();

    press("pointerdown");
    await waitFor(() => expect(run).toHaveBeenCalledTimes(1), { timeout: 2000 });
  });
});
