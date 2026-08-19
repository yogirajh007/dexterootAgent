import { marked } from "/vendor/marked.esm.js";

function safeHref(value) {
  try {
    const url = new URL(value, window.location.origin);
    return ["http:", "https:", "mailto:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

function text(value) {
  return document.createTextNode(value ?? "");
}

function appendInline(parent, tokens = []) {
  for (const token of tokens) {
    if (token.type === "strong" || token.type === "em" || token.type === "del") {
      const element = document.createElement({ strong: "strong", em: "em", del: "del" }[token.type]);
      appendInline(element, token.tokens);
      parent.append(element);
    } else if (token.type === "codespan") {
      const code = document.createElement("code");
      code.textContent = token.text;
      parent.append(code);
    } else if (token.type === "br") {
      parent.append(document.createElement("br"));
    } else if (token.type === "link") {
      const href = safeHref(token.href);
      if (!href) {
        appendInline(parent, token.tokens);
        continue;
      }
      const link = document.createElement("a");
      link.href = href;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      appendInline(link, token.tokens);
      parent.append(link);
    } else if (token.type === "image") {
      const href = safeHref(token.href);
      const label = `Image: ${token.text || "link"}`;
      if (!href) {
        parent.append(text(label));
        continue;
      }
      const link = document.createElement("a");
      link.href = href;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = label;
      parent.append(link);
    } else if (token.type === "html") {
      parent.append(text(token.raw));
    } else if (token.tokens?.length) {
      appendInline(parent, token.tokens);
    } else {
      parent.append(text(token.text ?? token.raw));
    }
  }
}

function appendTable(parent, token) {
  const wrapper = document.createElement("div");
  wrapper.className = "markdown-table-wrap";
  const table = document.createElement("table");
  const head = document.createElement("thead");
  const headingRow = document.createElement("tr");

  for (const cell of token.header ?? []) {
    const heading = document.createElement("th");
    appendInline(heading, cell.tokens);
    headingRow.append(heading);
  }
  head.append(headingRow);
  table.append(head);

  const body = document.createElement("tbody");
  for (const row of token.rows ?? []) {
    const tableRow = document.createElement("tr");
    for (const cell of row) {
      const data = document.createElement("td");
      appendInline(data, cell.tokens);
      tableRow.append(data);
    }
    body.append(tableRow);
  }
  table.append(body);
  wrapper.append(table);
  parent.append(wrapper);
}

function appendBlocks(parent, tokens = []) {
  for (const token of tokens) {
    if (token.type === "space") continue;

    if (token.type === "paragraph" || token.type === "text") {
      const paragraph = document.createElement("p");
      appendInline(paragraph, token.tokens ?? [token]);
      parent.append(paragraph);
    } else if (token.type === "heading") {
      const heading = document.createElement(`h${Math.min(6, token.depth + 1)}`);
      appendInline(heading, token.tokens);
      parent.append(heading);
    } else if (token.type === "code") {
      const pre = document.createElement("pre");
      const code = document.createElement("code");
      if (token.lang) code.dataset.language = token.lang;
      code.textContent = token.text;
      pre.append(code);
      parent.append(pre);
    } else if (token.type === "blockquote") {
      const quote = document.createElement("blockquote");
      appendBlocks(quote, token.tokens);
      parent.append(quote);
    } else if (token.type === "list") {
      const list = document.createElement(token.ordered ? "ol" : "ul");
      if (token.ordered && Number.isInteger(token.start) && token.start !== 1) list.start = token.start;
      for (const item of token.items ?? []) {
        const listItem = document.createElement("li");
        if (item.task) {
          const checkbox = document.createElement("input");
          checkbox.type = "checkbox";
          checkbox.checked = item.checked;
          checkbox.disabled = true;
          checkbox.setAttribute("aria-label", item.checked ? "Completed" : "Not completed");
          listItem.append(checkbox);
        }
        appendBlocks(listItem, item.tokens);
        list.append(listItem);
      }
      parent.append(list);
    } else if (token.type === "table") {
      appendTable(parent, token);
    } else if (token.type === "hr") {
      parent.append(document.createElement("hr"));
    } else if (token.type === "html") {
      const paragraph = document.createElement("p");
      paragraph.textContent = token.raw;
      parent.append(paragraph);
    } else {
      const paragraph = document.createElement("p");
      paragraph.textContent = token.text ?? token.raw ?? "";
      parent.append(paragraph);
    }
  }
}

export function renderMarkdown(source) {
  const fragment = document.createDocumentFragment();
  appendBlocks(fragment, marked.lexer(source ?? "", { gfm: true, breaks: true }));
  return fragment;
}
