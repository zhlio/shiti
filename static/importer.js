/**
 * 本地题库解析：读取 DOCX/PDF 文字，识别单选、多选、判断及答案解析。
 * 返回统一题目结构与跳过原因，不写入题库或修改学习记录。
 */
(function (root) {
  "use strict";

  const WORD_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const questionPattern = /^\s*(?:第\s*)?(\d{1,5})\s*[.．、)）]\s*(.*)$/;
  const optionPattern = /^\s*([A-H])\s*[.．、):：）]\s*(.*)$/i;
  const answerPattern = /^\s*(?:(?:标准|正确|参考)?答案|Answer)\s*[：:]\s*(.*)$/i;
  const explanationPattern = /^\s*(?:(?:答案)?解析|Explanation)\s*[：:]\s*(.*)$/i;
  const singleSection = /^\s*(?:[一二三四五六七八九十]+[、.．]\s*)?(?:单选题|单项选择题)/;
  const multipleSection = /^\s*(?:[一二三四五六七八九十]+[、.．]\s*)?(?:多选题|多项选择题)/;
  const judgmentSection = /^\s*(?:[一二三四五六七八九十]+[、.．]\s*)?(?:判断题|是非题)/;
  const kindNames = { "判断题": "judgment", "判断": "judgment", "是非题": "judgment", "单选题": "single", "多选题": "multiple" };

  function readKindMarker(stem) {
    const marker = stem.match(/[【[(（]\s*(判断题|判断|是非题|单选题|多选题)\s*[】\])）]/) ||
      stem.match(/^(?:(?:题型|类型)\s*[：:]\s*)?(判断题|是非题|单选题|多选题)\s*[：:]\s*/);
    return marker ? { kind: kindNames[marker[1]], stem: stem.replace(marker[0], "").trim() } : { stem };
  }

  function judgmentValue(value) {
    const normalized = String(value || "").trim().replace(/^(?:选项|选|为|是)\s*/, "")
      .replace(/^[\s（(【\[]+|[\s）)】\]。.,，]+$/g, "").toLowerCase();
    if (/^(?:正确|对|√|✓|✔|true)$/.test(normalized)) return true;
    if (/^(?:错误|错|×|✕|✗|false)$/.test(normalized)) return false;
    return null;
  }

  function judgmentAnswer(options, rawAnswer) {
    const normalized = String(rawAnswer || "").trim().replace(/^(?:选项|选|为|是)\s*/, "")
      .replace(/^[\s（(【\[]+|[\s）)】\]。.,，]+$/g, "");
    let value = judgmentValue(normalized);
    if (options.length) {
      const meanings = options.map(option => judgmentValue(option.text));
      // Explicit options must name both truth values; never guess what an
      // arbitrary A/B option means, including reversed 正确/错误 ordering.
      if (options.length !== 2 || new Set(options.map(option => option.key)).size !== 2 ||
          !meanings.includes(true) || !meanings.includes(false)) return null;
      if (/^[A-H]$/i.test(normalized)) {
        const index = options.findIndex(option => option.key === normalized.toUpperCase());
        value = index < 0 ? null : meanings[index];
      }
    } else if (/^[AB]$/i.test(normalized)) {
      value = normalized.toUpperCase() === "A";
    }
    return value === null ? null : [value ? "A" : "B"];
  }

  const importerScriptUrl = typeof document !== "undefined" && document.currentScript && document.currentScript.src;

  function docxText(arrayBuffer) {
    if (!root.JSZip) throw new Error("缺少 DOCX 解析组件 JSZip");
    return root.JSZip.loadAsync(arrayBuffer).then(async (zip) => {
      const entry = zip.file("word/document.xml");
      if (!entry) throw new Error("DOCX 文件损坏或格式不受支持");
      const xml = new DOMParser().parseFromString(await entry.async("string"), "application/xml");
      if (xml.querySelector("parsererror")) throw new Error("DOCX 内容无法解析");
      const paragraphs = Array.from(xml.getElementsByTagNameNS(WORD_NS, "p"));
      return paragraphs.map((paragraph) => {
        let value = "";
        for (const node of paragraph.getElementsByTagName("*")) {
          if (node.namespaceURI !== WORD_NS) continue;
          if (node.localName === "t") value += node.textContent || "";
          if (node.localName === "tab") value += "\t";
          if (node.localName === "br") value += "\n";
        }
        return value.trim();
      }).filter(Boolean).join("\n");
    });
  }

  function rowsFor(items) {
    const rows = [];
    const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
    for (const item of sorted) {
      let row = rows.find((candidate) => Math.abs(candidate.y - item.y) <= 2.5);
      if (!row) {
        row = { y: item.y, items: [] };
        rows.push(row);
      }
      row.items.push(item);
    }
    return rows.sort((a, b) => b.y - a.y).map((row) => {
      const segments = row.items.sort((a, b) => a.x - b.x);
      let text = "";
      let edge = 0;
      for (const item of segments) {
        const gap = item.x - edge;
        if (text && gap > Math.max(2, item.height * 0.24)) text += " ";
        text += item.text;
        edge = Math.max(edge, item.x + item.width);
      }
      return text.trim();
    }).filter(Boolean);
  }

  function pdfPageText(content, pageWidth) {
    const items = content.items.filter((item) => item.str && item.str.trim()).map((item) => ({
      x: item.transform[4], y: item.transform[5],
      width: item.width || 0, height: Math.abs(item.height || item.transform[3] || 10),
      text: item.str,
    }));
    if (!items.length) return "";
    const middle = pageWidth / 2;
    const byHeight = [];
    for (const item of [...items].sort((a, b) => b.y - a.y)) {
      let row = byHeight.find((candidate) => Math.abs(candidate.y - item.y) <= 2.5);
      if (!row) {
        row = { y: item.y, items: [] };
        byHeight.push(row);
      }
      row.items.push(item);
    }
    const pairedRows = byHeight.filter((row) => {
      const ordered = row.items.sort((a, b) => a.x - b.x);
      return ordered.some((item, index) => index > 0 &&
        item.x - (ordered[index - 1].x + ordered[index - 1].width) > pageWidth * 0.06 &&
        ordered[index - 1].x < middle && item.x > middle);
    }).length;
    if (pairedRows < 3) return rowsFor(items).join("\n");
    const left = [], right = [], spanning = [];
    for (const item of items) {
      if (item.x < middle - pageWidth * 0.03 && item.x + item.width > middle + pageWidth * 0.03) {
        spanning.push(item);
      } else if (item.x < middle) {
        left.push(item);
      } else {
        right.push(item);
      }
    }
    const columnTop = Math.max(...left.concat(right).map((item) => item.y));
    const top = spanning.filter((item) => item.y > columnTop);
    const other = spanning.filter((item) => item.y <= columnTop);
    return [...rowsFor(top), ...rowsFor(left), ...rowsFor(right), ...rowsFor(other)].join("\n");
  }

  async function pdfText(arrayBuffer) {
    if (!root.pdfjsLib) throw new Error("缺少 PDF 解析组件 PDF.js");
    if (!root.pdfjsLib.GlobalWorkerOptions.workerSrc && importerScriptUrl) {
      root.pdfjsLib.GlobalWorkerOptions.workerSrc = new URL("vendor/pdf.worker.min.js", importerScriptUrl).href;
    }
    const workerSource = root.pdfjsLib.GlobalWorkerOptions.workerSrc || "";
    const cMapUrl = importerScriptUrl
      ? new URL("vendor/cmaps/", importerScriptUrl).href
      : workerSource.replace(/pdf\.worker(?:\.min)?\.js(?:\?.*)?$/, "cmaps/");
    const task = root.pdfjsLib.getDocument({
      data: new Uint8Array(arrayBuffer),
      useSystemFonts: true,
      cMapUrl,
      cMapPacked: true,
      isEvalSupported: false,
      enableScripting: false,
    });
    const pdf = await task.promise;
    const pages = [];
    try {
      for (let index = 1; index <= pdf.numPages; index++) {
        const page = await pdf.getPage(index);
        pages.push(pdfPageText(await page.getTextContent(), page.view[2] - page.view[0]));
      }
    } finally {
      await pdf.destroy();
    }
    return pages.join("\n");
  }

  function splitOptions(line) {
    const markers = [...line.matchAll(/(?:^|\s)([A-H])\s*[.．、):：）]\s*/gi)];
    if (markers.length < 2) return [line];
    const parts = [];
    if (markers[0].index > 0) parts.push(line.slice(0, markers[0].index).trim());
    for (let index = 0; index < markers.length; index++) {
      const start = markers[index].index + (markers[index][0].startsWith(" ") ? 1 : 0);
      const end = index + 1 < markers.length ? markers[index + 1].index : line.length;
      parts.push(line.slice(start, end).trim());
    }
    return parts;
  }

  function parseText(text, filename) {
    const questions = [];
    const warnings = [];
    const lines = text.replace(/\u00a0/g, " ").replace(/\u200b/g, "").split(/\r?\n/);
    const baseTitle = (filename || "我的题库").replace(/\.(?:docx|pdf)$/i, "").replace(/_\d{4}-\d{2}-\d{2}$/, "");
    const firstQuestion = lines.findIndex((line) => questionPattern.test(line.trim()));
    const first = lines.slice(0, firstQuestion < 0 ? 0 : firstQuestion)
      .map((line) => line.trim()).find((line) => line &&
        !singleSection.test(line) && !multipleSection.test(line) && !judgmentSection.test(line) &&
        !/^(?:题型|类型)\s*[：:]/.test(line) && !(readKindMarker(line).kind && !readKindMarker(line).stem) &&
        !optionPattern.test(line) && !answerPattern.test(line) && !explanationPattern.test(line));
    const title = first && first.length <= 48 ? first : baseTitle;
    let current = null;
    let sectionKind = null;
    let phase = "stem";
    let skipped = 0;
    let skippedJudgments = 0;
    let rawAnswer = null;

    function finish() {
      if (!current) return;
      if (current.kind === "judgment") {
        const answer = judgmentAnswer(current.options, rawAnswer);
        if (!current.stem.trim() || !answer) { skippedJudgments++; return; }
        current.options = [{ key: "A", text: "正确" }, { key: "B", text: "错误" }];
        current.answer = answer;
      }
      const options = current.options;
      const keys = new Set(options.map((option) => option.key));
      if (current.stem.trim() && options.length >= 2 && current.answer.length &&
          current.answer.every((key) => keys.has(key))) {
        if (current.kind !== "judgment") current.kind = current.answer.length > 1 || current.kind === "multiple" ? "multiple" : "single";
        current.stem = current.stem.trim();
        current.explanation = current.explanation.trim();
        questions.push(current);
      } else {
        skipped++;
      }
    }

    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      const typeLine = line.match(/^(?:题型|类型)\s*[：:]\s*(判断题|判断|是非题|单选题|多选题)\s*$/);
      const standaloneMarker = readKindMarker(line);
      const declaredKind = typeLine ? kindNames[typeLine[1]] : !standaloneMarker.stem ? standaloneMarker.kind : null;
      if (declaredKind) {
        if (current && rawAnswer === null) current.kind = declaredKind;
        else { finish(); current = null; sectionKind = declaredKind; }
        continue;
      }
      if (line.length < 60 && !questionPattern.test(line) &&
          (singleSection.test(line) || multipleSection.test(line) || judgmentSection.test(line))) {
        finish();
        current = null;
        sectionKind = judgmentSection.test(line) ? "judgment" : multipleSection.test(line) ? "multiple" : "single";
        continue;
      }
      const numbered = line.match(questionPattern);
      if (numbered && (!current || current.kind === "judgment" || rawAnswer !== null || !current.options.length)) {
        finish();
        const marked = readKindMarker(numbered[2]);
        const pieces = splitOptions(marked.stem);
        const inlineOptions = pieces.length > 1 && !optionPattern.test(pieces[0])
          ? pieces.slice(1) : [];
        current = { number: Number(numbered[1]), kind: marked.kind || sectionKind || "single",
          stem: inlineOptions.length ? pieces[0] : marked.stem, options: [], answer: [], explanation: "" };
        rawAnswer = null;
        for (const piece of inlineOptions) {
          const option = piece.match(optionPattern);
          if (option) current.options.push({ key: option[1].toUpperCase(), text: option[2].trim() });
        }
        phase = current.options.length ? "option" : "stem";
        continue;
      }
      if (!current) continue;

      const answer = line.match(answerPattern);
      if (answer) {
        const answerText = answer[1].split(/(?:答案)?解析\s*[：:]|Explanation\s*[：:]/i)[0];
        rawAnswer = answerText;
        const prefix = answerText.match(/^\s*(?:选项|选|为|是)?\s*[（(]?\s*([A-H](?:[A-H\s,，、/]*)?)/i);
        current.answer = prefix ? [...new Set((prefix[1].match(/[A-H]/gi) || []).map((key) => key.toUpperCase()))] : [];
        const inline = line.match(/(?:答案)?解析\s*[：:]\s*(.*)$|Explanation\s*[：:]\s*(.*)$/i);
        if (inline) {
          current.explanation = (inline[1] || inline[2] || "").trim();
          phase = "explanation";
        } else {
          phase = "answer";
        }
        continue;
      }
      const explanation = line.match(explanationPattern);
      if (explanation) {
        current.explanation = explanation[1];
        phase = "explanation";
        continue;
      }

      const pieces = splitOptions(line);
      const firstOption = pieces[0].match(optionPattern);
      if (firstOption && (phase === "stem" || phase === "option")) {
        for (const piece of pieces) {
          const option = piece.match(optionPattern);
          if (option && !current.options.some((item) => item.key === option[1].toUpperCase())) {
            current.options.push({ key: option[1].toUpperCase(), text: option[2].trim() });
          }
        }
        phase = "option";
      } else if (phase === "stem") {
        current.stem += (current.stem ? "\n" : "") + line;
      } else if (phase === "option" && current.options.length) {
        current.options[current.options.length - 1].text += " " + line;
      } else if (phase === "explanation") {
        current.explanation += (current.explanation ? "\n" : "") + line;
      }
    }
    finish();
    if (skippedJudgments) warnings.push(`${skippedJudgments} 道判断题答案或选项无法识别，已跳过`);
    if (skipped) warnings.push(`${skipped} 道题缺少有效选项或答案，已跳过`);
    if (!questions.length) throw new Error("没有识别出带有效答案的题目，请检查文档格式");
    return { title, questions, warnings };
  }

  async function parseDocument(file) {
    const extension = (file.name || "").split(".").pop().toLowerCase();
    if (!["docx", "pdf"].includes(extension)) throw new Error("仅支持 DOCX 和 PDF 文件");
    let text;
    try {
      const buffer = await file.arrayBuffer();
      text = extension === "docx" ? await docxText(buffer) : await pdfText(buffer);
    } catch (error) {
      if (error.message && /缺少|损坏|不受支持/.test(error.message)) throw error;
      throw new Error(`${extension.toUpperCase()} 文件无法读取：${error.message || "文件可能已损坏或受密码保护"}`);
    }
    if (!text.trim()) throw new Error("文档中没有可提取的文字；扫描版 PDF 需要先进行 OCR");
    return parseText(text, file.name);
  }

  root.QuestionImporter = { parseDocument, parseText };
})(globalThis);
