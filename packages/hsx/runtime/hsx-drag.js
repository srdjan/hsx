// @light-fp adapter -- browser runtime
// @ts-nocheck: This authored browser runtime is validated through browser tests.
/**
 * A drag that sends a form. A handle is a submit button with `data-hsx-drag`.
 * A target has `data-hsx-drop`, a JSON object of form values. A drop calls
 * `form.requestSubmit(handle)`, so HTMX or the browser sends the form, as
 * after a click. The values go into the `formdata` event, not into the form:
 * a morph can change the form during the drag.
 */
(() => {
  // HTMX runs the scripts of a swapped body again.
  const RUNNING = Symbol.for("hsx.drag.running");
  if (document[RUNNING]) return;
  document[RUNNING] = true;

  const DROP = "data-hsx-drop";
  const OVER = "data-hsx-over";
  const DRAGGING = "data-hsx-dragging";
  const root = document.documentElement;
  const sheet = new CSSStyleSheet();
  // Without this rule, a touch scrolls the page and the browser stops the drag.
  // A style of the page such as `all: unset` must not remove it.
  sheet.replaceSync(
    "[data-hsx-drag]{touch-action:none!important;-webkit-user-select:none;user-select:none}",
  );
  document.adoptedStyleSheets.push(sheet);

  // From the first move until the pointer goes up. `values` is empty after Escape.
  let drag;
  let afterDrag = false;

  // The column is that of the pointer, and the row is that of the top edge of
  // the handle: a person holds a tall box at any height.
  const targets = () =>
    drag?.values
      ? document.elementsFromPoint(drag.x, drag.y + drag.top)
        .filter((element) => element.hasAttribute(DROP))
      : [];
  // Writes only a difference, because the observer below runs this again.
  const show = () => {
    const over = targets();
    for (const element of document.querySelectorAll(`[${OVER}]`)) {
      if (!over.includes(element)) element.removeAttribute(OVER);
    }
    for (const element of over) {
      if (!element.hasAttribute(OVER)) element.setAttribute(OVER, "");
    }
    const { handle } = drag;
    if (!drag.values) handle.form?.removeAttribute(DRAGGING);
    else if (handle.form?.getAttribute(DRAGGING) !== handle.value) {
      handle.form?.setAttribute(DRAGGING, handle.value);
    }
  };
  // A morph removes the attribute of the form, and the box would jump back.
  new MutationObserver(() => drag && show()).observe(root, {
    subtree: true,
    attributeFilter: [DRAGGING],
  });

  const stop = () => {
    drag.values = undefined;
    show();
    root.style.removeProperty("--hsx-drag-x");
    root.style.removeProperty("--hsx-drag-y");
  };

  // The handle and the pointer of a press. A second finger changes nothing.
  let down;
  document.addEventListener("pointerdown", (event) => {
    const handle = event.target.closest?.("[data-hsx-drag]");
    if (!handle?.form || event.button) return;
    if (down && down.pointer !== event.pointerId) return;
    down = {
      handle,
      pointer: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      top: handle.getBoundingClientRect().top - event.clientY + 1,
    };
    handle.setPointerCapture(event.pointerId);
  });
  document.addEventListener("pointermove", (event) => {
    if (!down || down.pointer !== event.pointerId) return;
    const x = event.clientX - down.startX;
    const y = event.clientY - down.startY;
    if (!drag && Math.hypot(x, y) < 5) return;
    // The values of this moment go out, so an old version gets the refusal of
    // the server, also after a morph gave the form a new version.
    drag ??= { ...down, values: [...new FormData(down.handle.form)] };
    if (!drag.values) return;
    drag.x = event.clientX;
    drag.y = event.clientY;
    root.style.setProperty("--hsx-drag-x", x + "px");
    root.style.setProperty("--hsx-drag-y", y + "px");
    show();
  });
  document.addEventListener("keydown", (event) => {
    if (drag?.values && event.key === "Escape") stop();
  });

  const end = (event) => {
    if (!down || down.pointer !== event.pointerId) return;
    const ended = drag;
    down = undefined;
    if (!ended) return;
    const { handle, values } = ended;
    // The last move selected the targets that the person sees.
    const dropped = event.type === "pointerup" ? targets().reverse() : [];
    if (values) stop();
    drag = undefined;
    // The click that follows a drag must not send the form a second time.
    afterDrag = event.type === "pointerup";
    setTimeout(() => afterDrag = false);
    if (!dropped.length || !handle.form) return;
    const fill = ({ formData }) => {
      for (const [name] of values) formData.delete(name);
      for (const [name, value] of values) formData.append(name, value);
      for (const target of dropped) {
        const sent = JSON.parse(target.getAttribute(DROP));
        for (const name in sent) formData.set(name, sent[name]);
      }
    };
    // HTMX and the browser read the form before requestSubmit() returns. A
    // form that is not valid sends nothing, and a later click must not get
    // these values.
    const { form } = handle;
    form.addEventListener("formdata", fill);
    form.requestSubmit(handle);
    form.removeEventListener("formdata", fill);
  };
  document.addEventListener("pointerup", end);
  document.addEventListener("pointercancel", end);
  document.addEventListener("click", (event) => {
    if (!afterDrag) return;
    event.preventDefault();
    event.stopPropagation();
  }, true);
})();
