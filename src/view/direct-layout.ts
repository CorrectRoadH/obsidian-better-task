import { setIcon } from "obsidian";
import { t as tr } from "../i18n";
import { areaHandler } from "../areas";
import { fromISO } from "../dates";
import { weekdayLabel } from "../weekday";
import { removeNode, resizePair, swapAreas, type LayoutPath } from "../layout-ops";
import { collectAreas } from "../saved-views";
import { isStackNode, type LayoutNode } from "../types";
import type { TaskCenterView } from "../view";

type Label = Parameters<typeof tr>[0];
const mime = "application/x-task-center-area";

function action(host: HTMLElement, label: Label, icon: string, run: () => void) {
  const button = host.createEl("button");
  button.setAttr("aria-label", tr(label));
  setIcon(button, icon);
  button.addEventListener("click", run);
  return button;
}

// @concord-code
// @concord-implements docs/feature/task-board/use-case/customize.md#direct
export function decorateLayout(v: TaskCenterView, root: HTMLElement, layout: LayoutNode): void {
  const count = collectAreas(layout).length;
  let index = 0;
  let source: number | null = null;
  const live = () => root.isConnected && v.editingLayout;
  function visit(node: LayoutNode, host: HTMLElement, path: LayoutPath) {
    if (isStackNode(node)) {
      const children = Array.from(host.children) as HTMLElement[];
      node.children.forEach((child, i) => {
        visit(child, children[i], [...path, i]);
        if (node.dir !== "row" || !i || v.contentEl.dataset.paneLayout !== "wide") return;
        const left = children[i - 1], right = children[i];
        const divider = host.createDiv({ cls: "tc-divider" });
        host.insertBefore(divider, right);
        const a = node.children[i - 1].weight ?? 1, b = child.weight ?? 1;
        const share = a / (a + b);
        const update = (ratio: number) => {
          if (!live()) return;
          v.commitLayout(resizePair(layout, path, i - 1, ratio));
          v.contentEl.querySelector<HTMLElement>(`[data-divider="${divider.dataset.divider}"]`)?.focus({ preventScroll: true });
        };
        divider.dataset.divider = [...path, i].join("-");
        divider.tabIndex = 0;
        divider.setAttr("role", "separator");
        divider.setAttr("aria-label", tr("design.resize"));
        divider.setAttr("aria-orientation", "vertical");
        divider.setAttr("aria-valuenow", String(Math.round(share * 100)));
        divider.addEventListener("keydown", e => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          e.stopPropagation();
          update(share + (e.key === "ArrowRight" ? .05 : -.05));
        });
        let drag: { x: number; width: number; ratio: number } | undefined;
        divider.addEventListener("pointerdown", e => {
          if (e.button !== 0 || !e.isPrimary) return;
          divider.setPointerCapture(e.pointerId);
          drag = { x: e.clientX, width: left.offsetWidth + right.offsetWidth, ratio: share };
        });
        divider.addEventListener("pointermove", e => {
          if (!drag || !drag.width || !divider.hasPointerCapture(e.pointerId)) return;
          drag.ratio = Math.min(.9, Math.max(.1, share + (e.clientX - drag.x) / drag.width));
          left.style.flexGrow = String((a + b) * drag.ratio);
          right.style.flexGrow = String((a + b) * (1 - drag.ratio));
          divider.setAttr("aria-valuenow", String(Math.round(drag.ratio * 100)));
        });
        divider.addEventListener("pointerup", () => {
          const ratio = drag?.ratio;
          drag = undefined;
          if (ratio !== undefined && ratio !== share) update(ratio);
        });
        divider.addEventListener("lostpointercapture", () => {
          if (!drag) return;
          drag = undefined;
          left.style.flexGrow = String(a);
          right.style.flexGrow = String(b);
          divider.setAttr("aria-valuenow", String(Math.round(share * 100)));
        });
      });
      return;
    }
    const i = index++;
    const tools = host.createDiv({ cls: "tc-layout-tools" });
    host.prepend(tools);
    const grip = tools.createSpan({ cls: "tc-grip" });
    grip.setAttr("aria-label", tr("design.swap"));
    setIcon(grip, "grip-vertical");
    grip.draggable = true;
    grip.addEventListener("dragstart", e => {
      if (!e.dataTransfer) return;
      source = i;
      e.dataTransfer.setData(mime, String(i));
      e.dataTransfer.effectAllowed = "move";
    });
    grip.addEventListener("dragend", () => { source = null; });
    const swap = (other: number) => {
      if (!live() || i === other) return;
      v.commitLayout(swapAreas(layout, i, other));
      const moved = v.contentEl.querySelector<HTMLElement>(`[data-layout-index="${other}"]`);
      moved?.querySelector("input")?.focus({ preventScroll: true });
      moved?.scrollIntoView({ block: "nearest" });
    };
    tools.addEventListener("dragover", e => {
      if (source === null || source === i || !e.dataTransfer?.types.includes(mime)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      tools.addClass("is-target");
    });
    tools.addEventListener("dragleave", () => tools.removeClass("is-target"));
    tools.addEventListener("drop", e => {
      if (source === null || e.dataTransfer?.getData(mime) !== String(source)) return;
      e.preventDefault();
      e.stopPropagation();
      swap(source);
    });
    const name = tools.createEl("input", { type: "text" });
    name.setAttr("aria-label", tr("savedViews.queryEditorAreaTitle"));
    name.placeholder = tr(areaHandler(node.type).labelKey as Label);
    name.value = v.localizeBuiltinTitle(node.id, node.title);
    const original = name.value;
    name.addEventListener("keydown", e => {
      if (e.isComposing) return;
      if (e.key === "Escape") name.value = original;
      if (e.key === "Enter" || e.key === "Escape") {
        e.stopPropagation();
        e.preventDefault();
        name.blur();
      }
    });
    name.addEventListener("change", () => {
      if (live() && name.value !== original) v.setAreaTitle(i, name.value);
    });
    action(tools, "design.before", "arrow-up", () => swap(i - 1)).disabled = i === 0;
    action(tools, "design.after", "arrow-down", () => swap(i + 1)).disabled = i === count - 1;
    action(tools, "savedViews.layoutDelete", "minus-circle", () => {
      if (live()) v.commitLayout(removeNode(layout, path));
    }).disabled = count === 1;
  }
  visit(layout, root.firstElementChild as HTMLElement, []);
  const add = root.createEl("button", { cls: "tc-add-area", text: "+ " + tr("savedViews.layoutAddArea") });
  add.addEventListener("click", e => v.addLayoutArea(e));
}

// A single visible week owns these targets. Multiple weeks would be ambiguous.
export function attachScheduleStrip(v: TaskCenterView, root: HTMLElement): void {
  const weeks = root.querySelectorAll<HTMLElement>(".bt-week");
  if (weeks.length !== 1) return;
  const week = weeks[0];
  const strip = v.contentEl.createDiv({ cls: "tc-schedule-strip" });
  strip.setAttr("aria-label", tr("design.schedule"));
  for (const cell of Array.from(week.querySelectorAll<HTMLElement>(".bt-week-col[data-date]"))) {
    const iso = cell.dataset.date!;
    const day = fromISO(iso);
    const target = strip.createDiv({ text: weekdayLabel(day.getDay()) + " " + day.getDate() });
    target.dataset.scheduleDate = iso;
    v.makeDropZone(target, iso);
  }
  const body = root.parentElement!;
  const sync = () => strip.toggleClass("is-needed", week.getBoundingClientRect().bottom <= body.getBoundingClientRect().top + 30);
  body.addEventListener("scroll", sync, { passive: true });
  sync();
}
