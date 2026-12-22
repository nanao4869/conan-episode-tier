// Saving a Tier board as images: the save dialog (rows to include, format, number of images) and the drawing itself.
// Shared by opening.html, holmes.html and characters.html. script.js (the episode page) has its own copy of this logic.
"use strict";

window.createBoardSave = ({ boardEl, getTiers, unit, storagePrefix, filePrefix, textColorFor, toast }) => {
  const $ = (id) => document.getElementById(id);

  async function exportImage(format = "png") {
    const { stage, clone } = exportClone(true);
    try {
      if (saveSplit === "one") return [await captureNode(clone, format)];
      const pages = planPages(clone).map((pieces, i, all) => {
        const page = clone.cloneNode(false);
        page.append(clone.querySelector(".list-title").cloneNode(true));
        const tiers = clone.querySelector(".tiers").cloneNode(false);
        pieces.forEach(({ tier, from, to }) => {
          const t = tier.cloneNode(true);
          [...t.querySelectorAll(".tier-items > .item")].forEach((n, k) => {
            if (k < from || k >= to) n.remove();
          });
          tiers.append(t);
        });
        page.append(tiers);
        const credit = clone.querySelector(".board-credit").cloneNode(true);
        if (all.length > 1) credit.prepend(Object.assign(document.createElement("span"), { className: "page-no", textContent: `${i + 1} / ${all.length}` }));
        page.append(credit);
        return page;
      });
      clone.remove();
      stage.append(...pages);
      const urls = [];
      for (const page of pages) urls.push(await captureNode(page, format));
      return urls;
    } finally {
      stage.remove();
    }
  }

  // The board as it will be saved, laid out off-screen. `eager` loads the pictures (not needed just to measure).
  function exportClone(eager) {
    const stage = document.createElement("div");
    stage.className = "export-stage";
    const clone = boardEl.cloneNode(true);
    clone.removeAttribute("id");
    clone.classList.add("exporting");
    clone.querySelectorAll(".no-export").forEach((n) => n.remove());
    clone.querySelectorAll(".item").forEach((n) => n.classList.remove("drag-source", "found", "pulse", "op-playing"));
    if (eager) clone.querySelectorAll("img").forEach((img) => img.setAttribute("loading", "eager"));
    clone.querySelector(".list-title").removeAttribute("contenteditable");
    clone.querySelectorAll(".tier").forEach((t) => {
      if (!isSavedTier(t.dataset.id)) t.remove();
    });
    stage.append(clone);
    document.body.append(stage);
    return { stage, clone };
  }

  // CSS px. Pages this tall are drawn at 2x, i.e. 2000 x 4000px: inside X's 4096px limit, so X doesn't shrink them.
  const PAGE_MAX_H = 2000;

  // Groups the (laid-out) rows of an export clone into pages: [[{tier, from, to}, ...], ...], item ranges per row.
  // "split" fills pages up to the SNS-safe height; a number N gives N pages of about equal height (the shortest
  // page height that still fits in N). `tooTall` = some page is over the SNS-safe height.
  function planPages(clone) {
    const rows = [...clone.querySelectorAll(".tier")].map((tier) => {
      const h = tier.getBoundingClientRect().height;
      const items = [...tier.querySelectorAll(".tier-items > .item")];
      const tops = [...new Set(items.map((n) => n.offsetTop))];
      const pitch = tops.length > 1 ? tops[1] - tops[0] : h;
      return { tier, h, items, tops, pitch, extra: Math.max(0, h - tops.length * pitch) };
    });
    const tiersH = rows.reduce((s, r) => s + r.h, 0);
    const safe = Math.max(300, PAGE_MAX_H - (clone.getBoundingClientRect().height - tiersH)); // minus title, credit, padding
    const count = Number(saveSplit);
    if (!count) return Object.assign(packPages(rows, safe), { tooTall: false });
    let lo = Math.min(safe, ...rows.map((r) => r.extra + r.pitch));
    let hi = Math.max(tiersH, lo);
    while (hi - lo > 4) {
      const mid = (lo + hi) / 2;
      if (fillPages(rows, mid).length <= count) hi = mid;
      else lo = mid;
    }
    return Object.assign(fillPages(rows, hi), { tooTall: hi > safe });
  }

  // Like packPages, but a row continues on the next page from wherever the page filled up, so pages come out
  // about the same height (used when the user picked the number of pages).
  function fillPages(rows, budget) {
    const pages = [];
    let cur = [];
    let used = 0;
    const next = () => {
      pages.push(cur);
      cur = [];
      used = 0;
    };
    rows.forEach(({ tier, h, items, tops, pitch, extra }) => {
      if (items.length < 2 || tops.length < 2) {
        if (cur.length && used + h > budget) next();
        cur.push({ tier, from: 0, to: items.length });
        used += h;
        return;
      }
      let line = 0;
      while (line < tops.length) {
        let fit = Math.floor((budget - used - extra) / pitch);
        if (fit < 1 && cur.length) {
          next();
          fit = Math.floor((budget - extra) / pitch);
        }
        fit = Math.min(Math.max(1, fit), tops.length - line);
        const hi = tops[line + fit];
        const from = items.findIndex((n) => n.offsetTop >= tops[line]);
        const to = hi === undefined ? items.length : items.findIndex((n) => n.offsetTop >= hi);
        cur.push({ tier, from, to });
        used += extra + fit * pitch;
        line += fit;
      }
    });
    if (cur.length || !pages.length) pages.push(cur);
    return pages;
  }

  function packPages(rows, budget) {
    const pieces = [];
    rows.forEach(({ tier, h, items, tops, pitch, extra }) => {
      if (h <= budget || items.length < 2) return pieces.push({ tier, from: 0, to: items.length, h });
      // Too tall for one page: cut between lines of cards.
      const linesPer = Math.max(1, Math.floor((budget - extra) / pitch));
      for (let line = 0; line < tops.length; line += linesPer) {
        const lo = tops[line];
        const hi = tops[line + linesPer];
        const from = items.findIndex((n) => n.offsetTop >= lo);
        const to = hi === undefined ? items.length : items.findIndex((n) => n.offsetTop >= hi);
        pieces.push({ tier, from, to, h: extra + (Math.min(line + linesPer, tops.length) - line) * pitch });
      }
    });
    const pages = [];
    let cur = [];
    let used = 0;
    pieces.forEach((p) => {
      if (cur.length && used + p.h > budget) {
        pages.push(cur);
        cur = [];
        used = 0;
      }
      cur.push(p);
      used += p.h;
    });
    if (cur.length || !pages.length) pages.push(cur);
    return pages;
  }

  // Draws an off-screen node (already in the document) into an image data URL, PNG or JPEG.
  async function captureNode(node, format, background = "#121216") {
    await Promise.all([...node.querySelectorAll("img")].map((img) => (img.decode ? img.decode().catch(() => {}) : Promise.resolve())));
    // Integer size, so the scale onto the canvas stays clean (same lesson as the profile card app).
    const width = Math.round(node.getBoundingClientRect().width);
    const height = Math.ceil(node.getBoundingClientRect().height);
    // Keep total pixels under what mobile browsers can draw on one canvas.
    const pixelRatio = Math.max(1, Math.min(2, Math.sqrt(16000000 / (width * height))));
    const options = {
      pixelRatio,
      skipFonts: true,
      cacheBust: false,
      width,
      height,
      backgroundColor: background, // opaque, which JPEG needs anyway
    };
    return format === "jpeg" ? await htmlToImage.toJpeg(node, { ...options, quality: 0.92 }) : await htmlToImage.toPng(node, options);
  }

  function dateStamp() {
    const d = new Date();
    return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  }

  async function withProgress(btn, idleText, task) {
    btn.disabled = true;
    btn.textContent = "画像を生成中...";
    try {
      return await task();
    } catch (err) {
      console.error(err);
      alert(
        location.protocol === "file:"
          ? "画像の生成に失敗しました。\n\nHTMLファイルを直接開いていると、ブラウザの制限で画像を保存できません。ローカルサーバー経由で開き直してください。"
          : "画像の生成に失敗しました。もう一度お試しください。"
      );
      return null;
    } finally {
      btn.disabled = false;
      btn.textContent = idleText;
    }
  }

  const imageName = (format, part) => `${filePrefix}_${dateStamp()}${part ? `_${part}` : ""}.${format === "jpeg" ? "jpg" : "png"}`;

  function downloadImage(dataUrl, name) {
    const a = document.createElement("a");
    a.download = name;
    a.href = dataUrl;
    a.click();
  }

  const FORMAT_KEY = `${storagePrefix}.format`;
  const SPLIT_KEY = `${storagePrefix}.split`;
  const SAVE_IDLE = "画像で保存";
  const saveBtn = $("saveBtn");
  const splitSel = $("saveSplit");
  const formatInputs = document.querySelectorAll('input[name="format"]');
  let saveFormat = "png";
  let saveSplit = "split"; // "one", "split" (automatic) or a page count "2".."10"
  try {
    if (localStorage.getItem(FORMAT_KEY) === "jpeg") saveFormat = "jpeg";
    const v = localStorage.getItem(SPLIT_KEY);
    if ([...splitSel.options].some((o) => o.value === v)) saveSplit = v;
  } catch (e) {
    /* storage unavailable: keep the defaults */
  }
  formatInputs.forEach((r) => {
    r.checked = r.value === saveFormat;
    r.addEventListener("change", () => {
      saveFormat = r.value;
      try {
        localStorage.setItem(FORMAT_KEY, saveFormat);
      } catch (e) {
        /* not remembered, still works */
      }
    });
  });

  const saveExcluded = new Set(); // tier ids left out (in memory only; a new row is always included)
  const isSavedTier = (id) => !saveExcluded.has(id);
  const saveDlg = $("saveDialog");
  const saveRowsEl = $("saveRows");

  function renderSaveRows() {
    saveRowsEl.replaceChildren(
      ...getTiers().map((t) => {
        const label = document.createElement("label");
        label.className = "save-row";
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = isSavedTier(t.id);
        cb.addEventListener("change", () => {
          if (cb.checked) saveExcluded.delete(t.id);
          else saveExcluded.add(t.id);
          updateSaveHint();
        });
        const chip = document.createElement("span");
        chip.className = "save-row-chip";
        chip.style.background = t.color;
        chip.style.color = textColorFor(t.color);
        chip.textContent = t.name.split("\n")[0] || " ";
        const sub = t.name.split("\n").slice(1).join(" ");
        label.append(cb, chip, document.createTextNode(`${sub ? `${sub}　` : ""}${t.items.length}${unit}`));
        return label;
      })
    );
  }

  function updateSaveHint() {
    const n = getTiers().filter((t) => isSavedTier(t.id)).length;
    const go = $("saveGoBtn");
    const hint = $("saveHint");
    go.disabled = !n;
    hint.textContent = "";
    if (!n || saveSplit === "one") return void (go.textContent = "保存する");
    const { stage, clone } = exportClone(false);
    const plan = planPages(clone);
    stage.remove();
    const pages = plan.length;
    go.textContent = `保存する（${pages}枚）`;
    const notes = [];
    if (plan.tooTall) notes.push("1枚が長く、SNSでは縮小されます");
    if (pages > 4) notes.push("Xに載せられるのは1回4枚まで");
    hint.textContent = notes.join("／");
  }

  splitSel.value = saveSplit;
  splitSel.addEventListener("change", () => {
    saveSplit = splitSel.value;
    try {
      localStorage.setItem(SPLIT_KEY, saveSplit);
    } catch (e) {
      /* not remembered, still works */
    }
    updateSaveHint();
  });
  $("saveRowsAll").addEventListener("click", () => {
    saveExcluded.clear();
    renderSaveRows();
    updateSaveHint();
  });
  $("saveRowsNone").addEventListener("click", () => {
    getTiers().forEach((t) => saveExcluded.add(t.id));
    renderSaveRows();
    updateSaveHint();
  });

  saveBtn.addEventListener("click", () => {
    renderSaveRows();
    updateSaveHint();
    saveDlg.showModal();
  });

  $("saveGoBtn").addEventListener("click", async () => {
    saveDlg.close();
    const format = saveFormat; // what was selected when the button was pressed
    const urls = await withProgress(saveBtn, SAVE_IDLE, () => exportImage(format));
    if (!urls) return;
    for (let i = 0; i < urls.length; i++) {
      downloadImage(urls[i], imageName(format, urls.length > 1 ? i + 1 : 0));
      if (i < urls.length - 1) await new Promise((r) => setTimeout(r, 400)); // browsers drop downloads fired all at once
    }
    if (urls.length > 1) toast(`${urls.length}枚の画像を保存しました`);
  });

  return { dateStamp };
};
