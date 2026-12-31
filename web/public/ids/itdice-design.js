/*! itdice-design v1.3.6 | 생성 파일: scripts/build.py. 직접 고치지 않는다 */
/*
 * File        : src/js/itdice-design.js
 * Description : 선택 동작. 의존성 없음. CSS만 써도 화면은 정상이다.
 *               data-ids-theme-toggle, data-ids-toggle-group, data-ids-tip, data-ids-copy,
 *               data-ids-open / data-ids-close(dialog), popover 메뉴, data-ids-retry, form[data-ids-busy],
 *               Ctrl K 검색, canvas.ids-plexus,
 *               IDS.toast(), IDS.confirm(), IDS.setProgress(), IDS.syncSelection(), IDS.lineChart(), IDS.columnChart()
 *               탭(role=tablist), data-ids-reveal / -step / -count / -sort / -select / -fullscreen, 파일 끌어다 놓기, Drawer
 *               data-ids-immersive-toggle(몰입형), IDS.setImmersive(), data-ids-autohide-toggle(도구줄 자동 숨김)
 * Created     : 2026-12-08
 * Last Updated: 2026-12-31
 */
(function () {
  "use strict";
  const root = document.documentElement;
  const KEY = "ids-theme";

  /* ---------- 테마 ---------- */
  function store(v) { try { localStorage.setItem(KEY, v); } catch (e) { /* 저장 불가 환경 */ } }
  function saved() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  if (!root.dataset.theme && saved()) root.dataset.theme = saved();
  function isDark() {
    return root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  }
  function setTheme(theme) {
    root.dataset.theme = theme;
    store(theme);
    redraw();
  }

  /* ---------- 툴팁 ---------- */
  /* 툴팁은 popover(최상위 레이어)라서 대화상자, Drawer, 전체 화면 위에서도 보인다.
     data-ids-tip 이 없어도 아이콘 버튼(.ids-btn--icon)과 .ids-avatar 는 aria-label 을 이름표로 보여준다 */
  const TIP_TARGET = "[data-ids-tip], .ids-btn--icon[aria-label], .ids-avatar[aria-label]";
  let tip, copied;
  function showTip(el, message) {
    if (!tip) {
      tip = document.createElement("div");
      tip.className = "ids-tooltip";
      tip.setAttribute("popover", "manual");
      document.body.appendChild(tip);
    }
    const auto = !message && !el.dataset.idsTip;
    /* 이름표는 버튼의 aria-label 과 같은 말이라 스크린 리더에는 한 번만 읽히게 한다 */
    if (auto) { tip.removeAttribute("role"); tip.setAttribute("aria-hidden", "true"); }
    else { tip.setAttribute("role", "status"); tip.removeAttribute("aria-hidden"); }
    tip.replaceChildren();
    (message || el.dataset.idsTip || el.getAttribute("aria-label")).split("|").forEach(function (text, i) {
      const line = document.createElement(i ? "span" : "b");
      line.textContent = text;
      tip.appendChild(line);
    });
    if (!tip.matches(":popover-open")) tip.showPopover();
    const anchor = (el.querySelector("i") || el).getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = Math.max(8, Math.min(root.clientWidth - w - 8, anchor.left + anchor.width / 2 - w / 2)) + "px";
    tip.style.top = (anchor.top - h - 10 < 8 ? anchor.bottom + 10 : anchor.top - h - 10) + "px";
  }
  function hideTip() { if (tip && tip.matches(":popover-open")) tip.hidePopover(); }
  addEventListener("scroll", hideTip, true);

  /* ---------- 로딩 상태 ---------- */
  function busy(button) {
    button.setAttribute("aria-busy", "true");
    if (button.dataset.idsBusyLabel) button.setAttribute("aria-label", button.dataset.idsBusyLabel);
    if (!button.querySelector(".ids-icon") && button.classList.contains("ids-btn--block")) {
      const spin = document.createElement("span");
      spin.className = "ids-spinner";
      spin.setAttribute("aria-hidden", "true");
      spin.append.apply(spin, [1, 2, 3, 4].map(function () { return document.createElement("i"); }));
      spin.dataset.idsAdded = "";
      button.prepend(spin);
    }
  }
  function idle() {
    document.querySelectorAll("[data-ids-retry][aria-busy], form[data-ids-busy] [aria-busy]").forEach(function (b) {
      b.removeAttribute("aria-busy");
      b.removeAttribute("aria-label");
      b.querySelectorAll("[data-ids-added]").forEach(function (s) { s.remove(); });
    });
  }
  /* 뒤로 가기로 돌아왔을 때 로딩 상태가 남지 않게 */
  addEventListener("pageshow", function (e) { if (e.persisted) idle(); });
  /* 로딩 중인 버튼은 마우스와 키보드 모두 다시 눌리지 않는다 */
  document.addEventListener("click", function (e) {
    if (e.target.closest('.ids-btn[aria-busy="true"]')) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  document.addEventListener("submit", function (e) {
    const form = e.target;
    if (form.hasAttribute("data-ids-busy") && !e.defaultPrevented && e.submitter) busy(e.submitter);
  });
  document.addEventListener("click", function (e) {
    const retry = e.target.closest("[data-ids-retry]");
    if (retry) setTimeout(function () { busy(retry); }, 0);
    const item = e.target.closest(".ids-menu > button, .ids-menu > a");
    if (item && item.parentElement.matches(":popover-open")) item.parentElement.hidePopover();
  });

  /* ---------- 검색 단축키: Ctrl K / ⌘ K ---------- */
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") hideTip();
    if ((e.key || "").toLowerCase() !== "k" || !(mac ? e.metaKey : e.ctrlKey) || e.altKey || e.shiftKey) return;
    const input = document.querySelector(".ids-search input");
    if (!input) return;
    e.preventDefault();
    input.focus();
    input.select();
  });

  /* 스크롤하면 떠 있는 것들은 닫는다 (버튼에서 떨어져 남지 않게) */
  addEventListener("scroll", function (e) {
    hideTip();
    if (e.target.classList && e.target.classList.contains("ids-menu")) return;
    document.querySelectorAll(".ids-menu:popover-open").forEach(function (m) { m.hidePopover(); });
  }, { capture: true, passive: true });

  /* ---------- 이벤트 위임: 나중에 추가한 요소도 동작한다 ---------- */
  document.addEventListener("click", function (e) {
    const t = e.target.closest("[data-ids-theme-toggle], [data-ids-toggle-group] > button, [data-ids-copy], [data-ids-open], [data-ids-close]");
    if (!t) return;
    if (t.hasAttribute("data-ids-theme-toggle")) setTheme(isDark() ? "light" : "dark");
    else if (t.parentElement.hasAttribute("data-ids-toggle-group")) {
      Array.prototype.forEach.call(t.parentElement.children, function (b) { b.setAttribute("aria-pressed", String(b === t)); });
      t.parentElement.dispatchEvent(new CustomEvent("ids-change", { bubbles: true, detail: { button: t } }));
    } else if (t.hasAttribute("data-ids-copy")) {
      const source = document.querySelector(t.dataset.idsCopy);
      if (source && navigator.clipboard) navigator.clipboard.writeText(source.textContent).then(function () {
        /* 버튼 글자를 바꾸면 폭이 변한다. 말풍선으로 알린다 */
        showTip(t, t.dataset.idsCopied || "복사됨");
        clearTimeout(copied);
        copied = setTimeout(hideTip, 1500);
      });
    } else if (t.hasAttribute("data-ids-open")) {
      const dialog = document.querySelector(t.dataset.idsOpen);
      if (dialog && dialog.showModal) dialog.showModal();
    } else {
      const open = t.closest("dialog");
      if (open) open.close();
    }
  });
  /* 포커스로 이름표를 띄우는 것은 Tab 으로 옮겨 왔을 때만이다.
     Drawer 나 대화상자가 열리며 첫 버튼(닫기)이 자동으로 포커스를 받을 때, 마우스를 올리지 않았는데 뜨지 않게 한다 */
  let tabbing = false;
  document.addEventListener("keydown", function (e) { tabbing = e.key === "Tab"; }, true);
  document.addEventListener("pointerdown", function () { tabbing = false; }, true);
  document.addEventListener("pointerover", function (e) {
    const el = e.target.closest && e.target.closest(TIP_TARGET);
    /* 터치는 손을 떼도 남아서 거슬린다 */
    if (el && !(e.pointerType === "touch" && !el.dataset.idsTip)) showTip(el);
  });
  document.addEventListener("focusin", function (e) {
    const el = e.target.closest && e.target.closest(TIP_TARGET);
    if (el && tabbing) showTip(el);
  });
  ["pointerout", "focusout"].forEach(function (name) {
    document.addEventListener(name, function (e) {
      const el = e.target.closest && e.target.closest(TIP_TARGET);
      /* 터치는 손을 떼면 pointerout이 바로 오므로 툴팁을 남긴다 */
      if (el && e.pointerType !== "touch" && !el.contains(e.relatedTarget)) hideTip();
    });
  });
  /* popover 메뉴를 "누른" 버튼 아래에 놓는다. 여러 버튼이 메뉴 하나를 같이 쓸 수 있다 */
  let opener = null;
  document.addEventListener("click", function (e) {
    const button = e.target.closest("[popovertarget]");
    if (button) opener = button;
  }, true);
  /* 위치를 잡기 전에는 보이지 않게 해서 한 프레임 번쩍임을 막는다 */
  document.addEventListener("beforetoggle", function (e) {
    if (e.newState === "open" && e.target.classList && e.target.classList.contains("ids-menu")) e.target.style.visibility = "hidden";
  }, true);
  document.addEventListener("toggle", function (e) {
    const menu = e.target;
    if (e.newState !== "open" || !menu.classList || !menu.classList.contains("ids-menu")) return;
    const from = opener && opener.getAttribute("popovertarget") === menu.id ? opener : document.querySelector('[popovertarget="' + menu.id + '"]');
    menu.style.visibility = "";
    if (!from) return;
    const r = from.getBoundingClientRect();
    menu.style.position = "fixed";
    menu.style.margin = "0";
    /* 폭은 왼쪽 끝(0)에서 가장 넓게 펼친 뒤 잰다. 버튼 위치에서 재면 남은 폭이 좁아 글자가 접힌 채로 재고,
       위치를 옮긴 뒤 폭이 늘어나 오른쪽 가장자리(스크롤바)를 넘어간다. root.clientWidth는 스크롤바를 뺀 폭이다.
       가장자리 여백 16px은 그림자(번짐 40px)가 스크롤바까지 번지지 않게 하는 값이다 */
    menu.style.left = "0px";
    const w = menu.offsetWidth;
    menu.style.left = Math.max(16, Math.min(r.left, root.clientWidth - w - 16)) + "px";
    menu.style.top = (r.bottom + menu.offsetHeight + 12 > innerHeight ? r.top - menu.offsetHeight - 6 : r.bottom + 6) + "px";
  }, true);

  /* ---------- Toast: IDS.toast(message, { tone, label, action, timeout }) ---------- */
  const TONES = { ok: "완료", info: "알림", warn: "주의", err: "실패" };
  let toasts;
  function icon(name) {
    const i = el("i", "ids-icon ids-icon--" + name);
    i.setAttribute("aria-hidden", "true");
    return i;
  }
  /* 알림은 화면에서 가장 위에 있는 요소 안에 있어야 보이고 눌린다.
     모달 대화상자(Drawer 포함)가 열리면 나머지 문서는 비활성이라 body 의 알림은 어두운 배경 밑에 깔린다.
     그래서 열린 모달 > 전체 화면 요소 > body 순으로 알림 영역을 옮겨 둔다 */
  function toastHome() {
    const modals = document.querySelectorAll("dialog:modal");
    return modals[modals.length - 1] || document.fullscreenElement || document.body;
  }
  function rehomeToasts() {
    if (!toasts) return;
    const home = toastHome();
    if (toasts.parentElement !== home) home.appendChild(toasts);
  }
  document.addEventListener("fullscreenchange", rehomeToasts);
  /* close 는 버블링하지 않는다. 확인 대화상자는 닫히면서 스스로 지워지므로 그 전에(캡처) 알림을 꺼내 둔다 */
  document.addEventListener("close", rehomeToasts, true);
  new MutationObserver(rehomeToasts).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ["open"] });
  function toast(input, opts) {
    const o = Object.assign({ tone: "ok" }, typeof input === "string" ? { message: input } : input, opts);
    if (!TONES[o.tone]) o.tone = "ok";
    if (!toasts) {
      toasts = el("div", "ids-toasts");
      toasts.setAttribute("role", "region");
      toasts.setAttribute("aria-label", "알림");
      toasts.setAttribute("aria-live", "polite");
      toastHome().appendChild(toasts);
    }
    const item = el("div", "ids-toast ids-toast--" + o.tone);
    if (o.tone === "err") item.setAttribute("role", "alert");
    item.append(el("span", "ids-badge ids-badge--" + o.tone, o.label || TONES[o.tone]), el("span", "ids-toast__msg", o.message));
    let timer, closed = false;
    function close() {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      item.classList.add("is-leaving");
      setTimeout(function () { item.remove(); }, reduce ? 0 : 160);
    }
    if (o.action) {
      const act = el("button", "ids-btn ids-btn--ghost ids-btn--sm", o.action.label);
      act.type = "button";
      act.addEventListener("click", function () { close(); if (o.action.onClick) o.action.onClick(); });
      item.appendChild(act);
    }
    const x = el("button", "ids-btn ids-btn--ghost ids-btn--icon ids-btn--sm");
    x.type = "button";
    x.setAttribute("aria-label", "닫기");
    x.appendChild(icon("close"));
    x.addEventListener("click", close);
    item.appendChild(x);
    const ms = o.timeout === undefined ? (o.tone === "err" ? 7000 : 4000) : o.timeout;
    function arm() { clearTimeout(timer); if (ms > 0 && !closed) timer = setTimeout(close, ms); }
    item.addEventListener("pointerenter", function () { clearTimeout(timer); });
    item.addEventListener("pointerleave", arm);
    item.addEventListener("focusin", function () { clearTimeout(timer); });
    item.addEventListener("focusout", arm);
    toasts.appendChild(item);
    while (toasts.children.length > 4) toasts.firstElementChild.remove();
    arm();
    return { close: close, element: item };
  }

  /* ---------- 확인 대화상자: await IDS.confirm({ title, message, confirm, cancel, tone: "danger" }) → true/false ---------- */
  function confirmDialog(input) {
    const o = Object.assign({ confirm: "확인", cancel: "취소", tone: "default" }, typeof input === "string" ? { title: input } : input);
    return new Promise(function (resolve) {
      const dialog = el("dialog", "ids-dialog");
      const heading = el("h3", "", o.title);
      heading.id = "ids-confirm-" + Date.now();
      dialog.setAttribute("aria-labelledby", heading.id);
      dialog.appendChild(heading);
      if (o.message) dialog.appendChild(el("p", "", o.message));
      const form = el("form", "ids-row ids-row--end");
      form.setAttribute("method", "dialog");
      const cancel = el("button", "ids-btn ids-btn--ghost", o.cancel);
      cancel.value = "cancel";
      const ok = el("button", "ids-btn " + (o.tone === "danger" ? "ids-btn--danger" : "ids-btn--primary"), o.confirm);
      ok.value = "ok";
      form.append(cancel, ok);
      dialog.appendChild(form);
      dialog.addEventListener("close", function () {
        const result = dialog.returnValue === "ok";
        dialog.remove();
        resolve(result);
      });
      document.body.appendChild(dialog);
      dialog.showModal();
      (o.tone === "danger" ? cancel : ok).focus();   // 되돌릴 수 없는 동작은 취소가 먼저 잡힌다
    });
  }

  /* ---------- 진행 표시 ---------- */
  function setProgress(node, value) {
    const v = Math.max(0, Math.min(100, value));
    node.style.setProperty("--ids-progress", v + "%");
    node.setAttribute("aria-valuenow", String(Math.round(v)));
    node.classList.remove("ids-progress--indeterminate");
  }

  /* ---------- 탭(패널): 화살표, Home, End ---------- */
  function selectTab(tab, silent) {
    const list = tab.closest('[role="tablist"]');
    list.querySelectorAll('[role="tab"]').forEach(function (t) {
      const on = t === tab, panel = document.getElementById(t.getAttribute("aria-controls"));
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
      if (panel) panel.hidden = !on;
    });
    if (!silent) list.dispatchEvent(new CustomEvent("ids-tab-change", { bubbles: true, detail: { tab: tab, panel: document.getElementById(tab.getAttribute("aria-controls")) } }));
  }
  document.addEventListener("click", function (e) {
    const tab = e.target.closest('[role="tab"]');
    if (tab) selectTab(tab);
  });
  document.addEventListener("keydown", function (e) {
    const tab = e.target.closest && e.target.closest('[role="tab"]');
    if (!tab) return;
    const tabs = Array.from(tab.closest('[role="tablist"]').querySelectorAll('[role="tab"]'));
    let i = tabs.indexOf(tab);
    if (e.key === "ArrowRight") i = (i + 1) % tabs.length;
    else if (e.key === "ArrowLeft") i = (i - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") i = 0;
    else if (e.key === "End") i = tabs.length - 1;
    else return;
    e.preventDefault();
    tabs[i].focus();
    selectTab(tabs[i]);
  });
  function initTabs() {
    document.querySelectorAll('[role="tablist"]').forEach(function (list) {
      const byHash = location.hash && list.querySelector('[role="tab"][aria-controls="' + location.hash.slice(1) + '"]');
      selectTab(byHash || list.querySelector('[role="tab"][aria-selected="true"]') || list.querySelector('[role="tab"]'), true);
    });
  }

  /* ---------- 폼: 비밀번호 보기, 숫자 스테퍼, 글자 수, 파일 ---------- */
  document.addEventListener("click", function (e) {
    const reveal = e.target.closest("[data-ids-reveal]");
    if (reveal) {
      const input = reveal.parentElement.querySelector("input"), show = input.type === "password";
      input.type = show ? "text" : "password";
      reveal.setAttribute("aria-pressed", String(show));
      reveal.setAttribute("aria-label", show ? "비밀번호 숨기기" : "비밀번호 보기");
      const ic = reveal.querySelector(".ids-icon");
      if (ic) { ic.classList.toggle("ids-icon--eye", !show); ic.classList.toggle("ids-icon--eye-off", show); }
    }
    const step = e.target.closest("[data-ids-step]");
    if (step) {
      const input = step.parentElement.querySelector("input");
      try { if (Number(step.dataset.idsStep) > 0) input.stepUp(); else input.stepDown(); } catch (err) { /* 범위를 벗어나는 값 */ }
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });
  function updateCount(area) {
    const out = area.parentElement.querySelector(".ids-count");
    if (!out) return;
    const max = Number(area.dataset.idsCount) || 0;
    out.textContent = area.value.length + (max ? " / " + max : "");
    out.classList.toggle("is-over", max > 0 && area.value.length > max);
  }
  document.addEventListener("input", function (e) { if (e.target.matches && e.target.matches("[data-ids-count]")) updateCount(e.target); });
  function showFileName(input) {
    const name = input.closest(".ids-file").querySelector(".ids-file__name"), files = input.files;
    if (!name.dataset.idsDefault) name.dataset.idsDefault = name.textContent;
    name.textContent = !files.length ? name.dataset.idsDefault : files[0].name + (files.length > 1 ? " 외 " + (files.length - 1) + "개" : "");
  }
  document.addEventListener("change", function (e) { if (e.target.matches && e.target.matches(".ids-file input[type=file]")) showFileName(e.target); });
  ["dragenter", "dragover"].forEach(function (name) {
    document.addEventListener(name, function (e) {
      const zone = e.target.closest && e.target.closest(".ids-file");
      if (zone) { e.preventDefault(); zone.classList.add("is-dragover"); }
    });
  });
  document.addEventListener("dragleave", function (e) {
    const zone = e.target.closest && e.target.closest(".ids-file");
    if (zone && !zone.contains(e.relatedTarget)) zone.classList.remove("is-dragover");
  });
  document.addEventListener("drop", function (e) {
    const zone = e.target.closest && e.target.closest(".ids-file");
    if (!zone) return;
    e.preventDefault();
    zone.classList.remove("is-dragover");
    const input = zone.querySelector("input[type=file]");
    if (e.dataTransfer && e.dataTransfer.files.length) { input.files = e.dataTransfer.files; showFileName(input); input.dispatchEvent(new Event("change", { bubbles: true })); }
  });

  /* ---------- 표: 정렬, 행 선택 ---------- */
  function setSortIcon(th, dir) {
    const ic = th.querySelector(".ids-icon");
    if (ic) ic.className = "ids-icon ids-icon--" + (dir === "ascending" ? "chevron-up" : dir === "descending" ? "chevron-down" : "sort");
  }
  function sortTable(th) {
    const table = th.closest("table"), idx = th.cellIndex, dir = th.getAttribute("aria-sort") === "ascending" ? "descending" : "ascending";
    table.querySelectorAll("th[aria-sort]").forEach(function (h) { h.setAttribute("aria-sort", "none"); setSortIcon(h, "none"); });
    th.setAttribute("aria-sort", dir);
    setSortIcon(th, dir);
    const body = table.tBodies[0], rows = Array.from(body.rows);
    const value = function (r) { const c = r.cells[idx]; return c.dataset.sort !== undefined ? c.dataset.sort : c.textContent.trim(); };
    const toNum = function (v) { return Number(String(v).replace(/,/g, "")); };
    const numeric = rows.every(function (r) { return value(r) !== "" && !isNaN(toNum(value(r))); });
    rows.sort(function (a, b) {
      const c = numeric ? toNum(value(a)) - toNum(value(b)) : value(a).localeCompare(value(b), "ko", { numeric: true });
      return dir === "ascending" ? c : -c;
    });
    rows.forEach(function (r) { body.appendChild(r); });
    table.dispatchEvent(new CustomEvent("ids-sort", { bubbles: true, detail: { column: idx, direction: dir } }));
  }
  function syncSelection(table) {
    const boxes = Array.from(table.querySelectorAll("tbody input[data-ids-select]")), checked = boxes.filter(function (b) { return b.checked; });
    boxes.forEach(function (b) { b.closest("tr").setAttribute("aria-selected", String(b.checked)); });
    const all = table.querySelector("input[data-ids-select-all]");
    if (all) { all.checked = boxes.length > 0 && checked.length === boxes.length; all.indeterminate = checked.length > 0 && checked.length < boxes.length; }
    const bar = table.dataset.idsBulkbar && document.querySelector(table.dataset.idsBulkbar);
    if (bar) {
      bar.hidden = checked.length === 0;
      const n = bar.querySelector("[data-ids-selected]");
      if (n) n.textContent = String(checked.length);
    }
    table.dispatchEvent(new CustomEvent("ids-select", { bubbles: true, detail: { rows: checked.map(function (b) { return b.closest("tr"); }) } }));
  }
  document.addEventListener("click", function (e) {
    const sort = e.target.closest("[data-ids-sort]");
    if (sort) sortTable(sort.closest("th"));
    const clear = e.target.closest("[data-ids-clear-selection]");
    if (clear) {
      const bar = clear.closest(".ids-bulkbar"), table = bar && document.querySelector('[data-ids-bulkbar="#' + bar.id + '"]');
      if (table) { table.querySelectorAll("input[data-ids-select], input[data-ids-select-all]").forEach(function (b) { b.checked = false; }); syncSelection(table); }
    }
    const drawer = e.target, pressed = pressedOn;
    pressedOn = null;
    /* 누르기 시작한 곳도 바깥일 때만 닫는다. 입력칸에서 글자를 드래그해 선택하다가 바깥에서 놓으면 브라우저가 click을
       drawer 자체에 보내서, 이 조건이 없으면 선택하던 중에 닫혔다 */
    if (drawer.matches && drawer.matches("dialog.ids-drawer") && drawer.open && (pressed === null || pressed === drawer)) drawer.close();   // 바깥(뒷배경)을 누르면 닫는다
  });
  /* 마지막으로 누르기 시작한 요소(위 click 처리에서 쓴다) */
  let pressedOn = null;
  document.addEventListener("pointerdown", function (e) { pressedOn = e.target; }, true);
  document.addEventListener("change", function (e) {
    const t = e.target, table = t.closest && t.closest("[data-ids-table]");
    if (!table) return;
    if (t.matches("input[data-ids-select-all]")) {
      table.querySelectorAll("tbody input[data-ids-select]").forEach(function (b) { b.checked = t.checked; });
      syncSelection(table);
    } else if (t.matches("input[data-ids-select]")) syncSelection(table);
  });

  /* ---------- 전체 화면 ---------- */
  document.addEventListener("click", function (e) {
    const btn = e.target.closest("[data-ids-fullscreen]");
    if (!btn) return;
    const target = document.querySelector(btn.dataset.idsFullscreen);
    if (document.fullscreenElement) document.exitFullscreen().catch(function () { /* 이미 끝난 경우 */ });
    else if (target && target.requestFullscreen) target.requestFullscreen().catch(function () { /* 브라우저가 거부하면 그대로 둔다 */ });
  });
  document.addEventListener("fullscreenchange", function () {
    const on = !!document.fullscreenElement;
    hideTip();
    /* 전체 화면에서는 창 가득이 의미가 없으므로 끈다 */
    document.querySelectorAll("[data-ids-immersive-toggle]").forEach(function (b) { b.disabled = on; });
    document.querySelectorAll("[data-ids-fullscreen]").forEach(function (b) {
      b.setAttribute("aria-pressed", String(on));
      b.setAttribute("aria-label", on ? "전체 화면 끝내기" : "전체 화면");
      const ic = b.querySelector(".ids-icon");
      if (ic) { ic.classList.toggle("ids-icon--maximize", !on); ic.classList.toggle("ids-icon--minimize", on); }
    });
  });

  /* ---------- 몰입형(창 가득) ---------- */
  function setImmersive(on) {
    on = !!on;
    root.toggleAttribute("data-ids-immersive", on);
    document.querySelectorAll("[data-ids-immersive-toggle]").forEach(function (b) {
      b.setAttribute("aria-pressed", String(on));
      b.setAttribute("aria-label", on ? "창 가득 끝내기" : "창 가득");
    });
    document.dispatchEvent(new CustomEvent("ids-immersive-change", { detail: { on: on } }));
  }
  document.addEventListener("click", function (e) {
    if (e.target.closest("[data-ids-immersive-toggle]")) setImmersive(!root.hasAttribute("data-ids-immersive"));
  });

  /* ---------- 도구줄 자동 숨김 ---------- */
  const AUTOHIDE_KEY = "ids-autohide";
  const EDGE = 24;          // 작업 영역 위쪽에서 이만큼(px) 안으로 마우스가 들어오면 도구줄이 내려온다
  const HIDE_DELAY = 800;   // 마우스가 벗어난 뒤 접히기까지(ms)
  const TOUCH_HIDE = 4000;  // 터치는 마우스처럼 벗어나는 일이 없으므로 위쪽을 누른 뒤 이 시간이 지나면 접는다(ms)
  const PEEK_TIME = 2200;   // 켠 직후, 몰입형·전체 화면에 들어간 직후에 위치를 알리려고 잠깐 보여 준다(ms)
  const hideTimers = new WeakMap();
  /* 도구줄을 펼쳐 두는 포커스는 Tab 키로 온 것만이다. 마우스로 버튼을 눌러도 포커스는 남는데, 그걸로 계속 펼쳐 두면 접히지 않는다 */
  let keyboardFocus = false;
  document.addEventListener("keydown", function (e) { if (e.key === "Tab") keyboardFocus = true; }, true);
  document.addEventListener("pointerdown", function () { keyboardFocus = false; }, true);
  function keyboardInside(bar) { return keyboardFocus && bar.contains(document.activeElement); }

  function savedAutohide() { try { return localStorage.getItem(AUTOHIDE_KEY) === "1"; } catch (e) { return false; } }
  function inImmersiveMode(stage) { return root.hasAttribute("data-ids-immersive") || document.fullscreenElement === stage; }

  function setToolbarOpen(stage, open) {
    clearTimeout(hideTimers.get(stage));
    hideTimers.delete(stage);
    stage.toggleAttribute("data-ids-toolbar-open", open);
  }
  /* 이미 접기를 예약했으면 그대로 둔다. 마우스가 움직일 때마다 미뤄지면 영영 안 접힌다 */
  function scheduleHide(stage, delay) {
    if (hideTimers.has(stage)) return;
    hideTimers.set(stage, setTimeout(function () {
      hideTimers.delete(stage);
      const bar = stage.querySelector(":scope > .ids-toolbar");
      if (bar && (bar.matches(":hover") || keyboardInside(bar))) return;   // 쓰는 중이면 둔다
      stage.removeAttribute("data-ids-toolbar-open");
    }, delay));
  }

  /* 버튼 상태와 열림 상태를 현재 모드(몰입형·전체 화면)에 맞춘다 */
  function syncAutohide() {
    document.querySelectorAll(".ids-stage").forEach(function (stage) {
      const toggle = stage.querySelector("[data-ids-autohide-toggle]");
      if (!toggle) return;
      if (!stage.hasAttribute("data-ids-autohide-ready")) {     // 처음 한 번: 저장해 둔 선택을 적용한다
        stage.setAttribute("data-ids-autohide-ready", "");
        stage.toggleAttribute("data-ids-autohide", savedAutohide());
      }
      const on = stage.hasAttribute("data-ids-autohide"), mode = inImmersiveMode(stage);
      toggle.disabled = !mode;                                   // 도구줄을 접는 것은 두 모드에서만 의미가 있다
      toggle.setAttribute("aria-pressed", String(on));
      toggle.setAttribute("aria-label", on ? "도구줄 항상 표시" : "도구줄 자동 숨김");
      if (on && mode) { setToolbarOpen(stage, true); scheduleHide(stage, PEEK_TIME); }
      else setToolbarOpen(stage, false);
    });
  }
  document.addEventListener("click", function (e) {
    const toggle = e.target.closest("[data-ids-autohide-toggle]");
    const stage = toggle && !toggle.disabled && toggle.closest(".ids-stage");
    if (!stage) return;
    const on = !stage.hasAttribute("data-ids-autohide");
    stage.toggleAttribute("data-ids-autohide", on);
    try { localStorage.setItem(AUTOHIDE_KEY, on ? "1" : "0"); } catch (err) { /* 저장 불가 환경 */ }
    syncAutohide();
  });
  function onStagePointer(e) {
    const stage = e.target.closest && e.target.closest(".ids-stage[data-ids-autohide]");
    if (!stage || !inImmersiveMode(stage)) return;
    if (e.clientY - stage.getBoundingClientRect().top <= EDGE || e.target.closest(".ids-toolbar")) {
      setToolbarOpen(stage, true);
      if (e.pointerType === "touch" || e.pointerType === "pen") scheduleHide(stage, TOUCH_HIDE);
    } else if (stage.hasAttribute("data-ids-toolbar-open")) scheduleHide(stage, HIDE_DELAY);
  }
  document.addEventListener("pointermove", onStagePointer, { passive: true });
  document.addEventListener("pointerdown", onStagePointer, { passive: true });   // 마우스가 없는 터치 화면에서도 위쪽을 누르면 내려온다
  /* 키보드로 도구줄에 들어오면 펼치고, 나가면 접는다 */
  document.addEventListener("focusin", function (e) {
    const stage = e.target.closest && e.target.closest(".ids-stage[data-ids-autohide]");
    if (stage && keyboardFocus && inImmersiveMode(stage) && e.target.closest(".ids-toolbar")) setToolbarOpen(stage, true);
  });
  document.addEventListener("focusout", function (e) {
    const stage = e.target.closest && e.target.closest(".ids-stage[data-ids-autohide]");
    if (stage && inImmersiveMode(stage) && e.target.closest(".ids-toolbar") && !(e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest(".ids-toolbar"))) scheduleHide(stage, HIDE_DELAY);
  });
  document.addEventListener("fullscreenchange", syncAutohide);
  document.addEventListener("ids-immersive-change", syncAutohide);

  /* ---------- 차트 ---------- */
  const NS = "http://www.w3.org/2000/svg";
  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function path(cls, d) {
    let p = document.createElementNS(NS, "path");
    p.setAttribute("class", cls);
    p.setAttribute("d", d);
    return p;
  }
  /** @type {Intl.NumberFormatOptions} */
  const COMPACT = { notation: "compact", maximumFractionDigits: 1 };
  function format(v) {
    return Math.abs(v) >= 10000 ? new Intl.NumberFormat("ko-KR", COMPACT).format(v) : String(+v.toFixed(2));
  }
  function noData(target) {
    const box = el("div", "ids-empty");
    box.appendChild(el("span", "", "표시할 데이터가 없어요"));
    target.replaceChildren(box);
  }
  function niceMax(v) {
    if (v <= 0) return 1;
    let unit = Math.pow(10, Math.floor(Math.log10(v)));
    return [1, 2, 2.5, 5, 10].map(function (m) { return m * unit; }).filter(function (m) { return m >= v; })[0];
  }

  /* opts: { labels: [], series: [{ name, values: [] }] (최대 3), unit, max, title } */
  function lineChart(target, opts) {
    if (opts.series.length > 3) throw new Error("IDS.lineChart: 시리즈는 3개까지. 나머지는 '기타'로 합치거나 차트를 나누세요.");
    let n = opts.labels.length, unit = opts.unit || "";
    if (!n || !opts.series.length) return noData(target);
    let max = opts.max || niceMax(Math.max.apply(null, opts.series.reduce(function (all, s) { return all.concat(s.values); }, [])));
    const X = function (i) { return n > 1 ? i / (n - 1) * 100 : 50; };
    const Y = function (v) { return 100 - v / max * 100; };
    let figure = el("figure", "ids-chart"), legend = el("div", "ids-legend");
    if (opts.series.length > 1) opts.series.forEach(function (s, i) { legend.appendChild(el("span", "s" + (i + 1), s.name)); });
    if (unit) legend.appendChild(el("em", "", unit));
    let plot = el("div", "ids-chart__plot"), grid = el("div", "ids-chart__grid");
    for (let g = 0; g <= 5; g++) {
      const line = el("span");
      line.style.top = Y(max / 5 * g) + "%";
      line.appendChild(el("b", "", format(max / 5 * g)));
      grid.appendChild(line);
    }
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 100 100");
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("aria-hidden", "true");
    opts.series.forEach(function (s, i) {
      let d = "M" + s.values.map(function (v, j) { return X(j) + "," + Y(v); }).join(" L");
      if (i === 0) svg.appendChild(path("ids-chart__area", d + " L100,100 L0,100Z"));
      svg.appendChild(path("ids-chart__line s" + (i + 1), d));
    });
    plot.append(grid, svg);
    let axis = el("div", "ids-chart__x"), step = Math.max(1, Math.ceil(n / 8));
    let table = el("table", "ids-table"), head = el("tr"), body = el("tbody"), thead = el("thead");
    head.appendChild(el("th", "", opts.title || "구간"));
    opts.series.forEach(function (s) { head.appendChild(el("th", "", s.name + (unit ? " (" + unit + ")" : ""))); });
    thead.appendChild(head);
    opts.labels.forEach(function (label, i) {
      const values = opts.series.map(function (s) { return s.name + " " + s.values[i] + (unit ? " " + unit : ""); });
      const hit = el("button", "ids-chart__hit");
      hit.type = "button";
      let half = 50 / Math.max(1, n - 1), left = Math.max(0, X(i) - half), width = Math.min(100, X(i) + half) - left;
      if (n === 1) { left = 0; width = 100; }
      hit.style.left = left + "%";
      hit.style.width = width + "%";
      hit.style.setProperty("--ids-at", (X(i) - left) / width * 100 + "%");
      hit.dataset.idsTip = [label, ...values].join("|");
      hit.setAttribute("aria-label", label + " " + values.join(", "));
      opts.series.forEach(function (s, k) {
        const dot = el("i", "s" + (k + 1));
        dot.style.top = Y(s.values[i]) + "%";
        hit.appendChild(dot);
      });
      plot.appendChild(hit);
      if (i % step === 0) {
        const tick = el("span", "", label);
        tick.style.left = X(i) + "%";
        axis.appendChild(tick);
      }
      const row = el("tr");
      row.appendChild(el("td", "", label));
      opts.series.forEach(function (s) { row.appendChild(el("td", "", String(s.values[i]))); });
      body.appendChild(row);
    });
    const details = el("details", "ids-chart__table");
    table.append(thead, body);
    details.append(el("summary", "", "표로 보기"), table);
    figure.append(legend, plot, axis, details);
    target.replaceChildren(figure);
  }

  /* opts: { labels: [], values: [], unit, max } — 단일 시리즈, 최댓값 강조 */
  function columnChart(target, opts) {
    if (!opts.values.length) return noData(target);
    const every = Math.ceil(opts.values.length / 12);
    let unit = opts.unit || "", peak = Math.max.apply(null, opts.values), max = opts.max || peak * 1.08 || 1;
    const box = el("div", "ids-columns");
    opts.values.forEach(function (v, i) {
      let col = el("button", "ids-col" + (v === peak ? " ids-col--peak" : ""));
      col.type = "button";
      col.dataset.idsTip = opts.labels[i] + "|" + v + unit;
      col.setAttribute("aria-label", opts.labels[i] + " " + v + unit);
      const bar = el("i");
      bar.style.height = v / max * 100 + "%";
      if (v === peak) bar.appendChild(el("b", "", v + unit));
      const label = el("span", "", opts.labels[i]);
      if (i % every) label.style.visibility = "hidden"; /* 칸이 많으면 라벨을 솎는다 */
      col.append(bar, label);
      box.appendChild(col);
    });
    target.replaceChildren(box);
  }

  /* ---------- plexus 배경 ---------- */
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let fields = [], running = false;
  function rng(seed) {
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      let x = Math.imul(seed ^ seed >>> 15, 1 | seed);
      x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x;
      return ((x ^ x >>> 14) >>> 0) / 4294967296;
    };
  }
  function build(f) {
    let rc = f.canvas.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2), R = rng(7);
    f.w = rc.width; f.h = rc.height;
    f.canvas.width = Math.round(f.w * d); f.canvas.height = Math.round(f.h * d);
    f.ctx.setTransform(d, 0, 0, d, 0, 0);
    let mobile = f.w < 640, n = Math.max(60, Math.min(220, Math.round(f.w * f.h / (mobile ? 2000 : 3200)))), guard = 0;
    f.pts = [];
    while (f.w && f.pts.length < n && guard++ < n * 80) {
      let x = R() * f.w, y = R() * f.h, u = x / f.w, v = y / f.h;
      const c = mobile ? 0.30 + 0.25 * Math.sin(u * Math.PI) : 0.95 - 1.05 * u + 0.12 * Math.sin(u * Math.PI * 2.2);
      let dd = Math.abs(v - c) / 0.21, right = mobile ? 1 : Math.min(1, Math.max(0, (u - 0.22) / 0.35));
      if (R() < Math.exp(-dd * dd) * right * 0.95 + 0.02)
        f.pts.push({ ax: x, ay: y, x: x, y: y, ph: R() * 6.283, s: 0.25 + R() * 0.5, amp: 6 * (0.4 + R() * 0.8), r: 2.1 * (0.6 + R() * 0.8) });
    }
  }
  function draw(f, t) {
    if (!f.w) return;
    let ctx = f.ctx, L = f.w < 640 ? 74 : 88, i, j, a, p;
    ctx.clearRect(0, 0, f.w, f.h);
    ctx.strokeStyle = ctx.fillStyle = getComputedStyle(f.canvas).color;
    f.pts.forEach(function (p) {
      const m = reduce ? 0 : 1;
      p.x = p.ax + Math.sin(t * p.s + p.ph) * p.amp * m;
      p.y = p.ay + Math.cos(t * p.s * 0.8 + p.ph) * p.amp * m;
    });
    for (i = 0; i < f.pts.length; i++) {
      a = f.pts[i];
      for (j = i + 1; j < f.pts.length; j++) {
        p = f.pts[j];
        let d = Math.hypot(a.x - p.x, a.y - p.y);
        if (d < L) { ctx.globalAlpha = (1 - d / L) * 0.55; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(p.x, p.y); ctx.stroke(); }
      }
    }
    ctx.globalAlpha = 1;
    f.pts.forEach(function (p) { ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.2832); ctx.fill(); });
  }
  function redraw() { fields.forEach(function (f) { draw(f, performance.now() / 1000); }); }
  function loop(now) {
    let any = false;
    fields.forEach(function (f) { if (f.visible) { any = true; draw(f, now / 1000); } });
    running = any;
    if (any) requestAnimationFrame(loop);
  }
  function plexus(canvas) {
    const f = { canvas: canvas, ctx: canvas.getContext("2d"), visible: false };
    if (!f.ctx) return;
    fields.push(f);
    new ResizeObserver(function () { build(f); draw(f, performance.now() / 1000); }).observe(canvas);
    if (!reduce) new IntersectionObserver(function (entries) {
      f.visible = entries[0].isIntersecting;
      if (f.visible && !running) { running = true; requestAnimationFrame(loop); }
    }).observe(canvas);
  }

  function init() {
    document.querySelectorAll("canvas.ids-plexus").forEach(plexus);
    initTabs();
    syncAutohide();
    document.querySelectorAll("[data-ids-count]").forEach(function (a) { const max = Number(a.dataset.idsCount); if (max > 0) a.maxLength = max; updateCount(a); });
    if (mac) document.querySelectorAll(".ids-search kbd").forEach(function (k) { k.textContent = "⌘ K"; });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", redraw);

  /* 서비스에서 부르는 공개 API */
  // noinspection JSUnusedGlobalSymbols
  window.IDS = { syncSelection: syncSelection, toast: toast, confirm: confirmDialog, setProgress: setProgress, selectTab: selectTab, busy: busy, idle: idle, lineChart: lineChart, columnChart: columnChart, setTheme: setTheme, setImmersive: setImmersive, plexus: plexus };
})();
