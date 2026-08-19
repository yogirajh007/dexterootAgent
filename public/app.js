import { ApiChatTransport } from "./api-chat.js";
import { renderMarkdown } from "./markdown.js";

const elements = {
  body: document.body,
  chatTitle: document.querySelector("#chat-title"),
  closeSidebar: document.querySelector("#close-sidebar"),
  composer: document.querySelector("#composer"),
  conversationList: document.querySelector("#conversation-list"),
  dismissError: document.querySelector("#dismiss-error"),
  errorBanner: document.querySelector("#error-banner"),
  errorMessage: document.querySelector("#error-message"),
  input: document.querySelector("#message-input"),
  messages: document.querySelector("#messages"),
  modelSelect: document.querySelector("#model-select"),
  newChat: document.querySelector("#new-chat"),
  openSidebar: document.querySelector("#open-sidebar"),
  sendButton: document.querySelector("#send-button"),
  sidebarScrim: document.querySelector("#sidebar-scrim"),
  stopButton: document.querySelector("#stop-button"),
};

const transport = new ApiChatTransport();
const state = {
  conversations: [],
  activeId: null,
  controller: null,
  runningConversationId: null,
};

function identifier() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
}

function activeConversation() {
  return state.conversations.find(({ id }) => id === state.activeId);
}

function createElement(tag, options = {}) {
  const element = document.createElement(tag);
  if (options.className) element.className = options.className;
  if (options.text !== undefined) element.textContent = options.text;
  return element;
}

function renderConversations() {
  elements.conversationList.replaceChildren(
    ...state.conversations.map((conversation) => {
      const button = createElement("button", { className: "conversation-button", text: conversation.title });
      button.type = "button";
      button.dataset.conversationId = conversation.id;
      if (conversation.id === state.activeId) button.setAttribute("aria-current", "page");
      return button;
    }),
  );
}

function messageElement(message) {
  const article = createElement("article", { className: `message ${message.role}` });

  if (message.role === "user") {
    article.append(createElement("div", { className: "message-bubble", text: message.text }));
    return article;
  }

  article.append(createElement("span", { className: "assistant-avatar", text: "D" }));
  const body = createElement("div");
  const content = createElement("div", {
    className: `assistant-content${message.status === "streaming" ? " streaming" : ""}`,
  });
  if (message.text) content.append(renderMarkdown(message.text));

  if (!message.text && message.status === "streaming") {
    content.append(createElement("span", { className: "message-status", text: message.activity ?? "Thinking…" }));
  }

  body.append(content);
  if (["stopped", "error"].includes(message.status)) {
    const actions = createElement("div", { className: "message-actions" });
    const retry = createElement("button", { className: "retry-button", text: "Retry" });
    retry.type = "button";
    retry.dataset.retryMessageId = message.id;
    actions.append(retry);
    body.append(actions);
  }
  article.append(body);
  return article;
}

function renderMessages({ scroll = false } = {}) {
  const conversation = activeConversation();
  if (!conversation) return;
  elements.chatTitle.textContent = conversation.title;

  if (conversation.messages.length === 0) {
    const welcome = document.querySelector("#welcome")?.cloneNode(true) ?? welcomeElement();
    elements.messages.replaceChildren(welcome);
  } else {
    elements.messages.replaceChildren(...conversation.messages.map(messageElement));
  }

  if (scroll) elements.messages.scrollTop = elements.messages.scrollHeight;
}

function welcomeElement() {
  const welcome = createElement("div", { className: "welcome" });
  welcome.id = "welcome";
  const mark = createElement("span", { className: "welcome-mark", text: "D" });
  mark.setAttribute("aria-hidden", "true");
  const heading = createElement("h1", { text: "How can I help?" });
  const description = createElement("p", { text: "Conversations now persist through the agent API." });
  const suggestions = createElement("div", { className: "suggestions" });
  suggestions.setAttribute("aria-label", "Suggested messages");
  for (const [label, prompt] of [
    ["Introduce yourself", "Hello, what can you do?"],
    ["Explain Milestone 2", "What is included in Milestone 2?"],
  ]) {
    const button = createElement("button", { text: label });
    button.type = "button";
    button.dataset.suggestion = prompt;
    suggestions.append(button);
  }
  welcome.append(mark, heading, description, suggestions);
  return welcome;
}

function setRunning(running) {
  elements.input.disabled = running;
  elements.modelSelect.disabled = running;
  elements.sendButton.hidden = running;
  elements.stopButton.hidden = !running;
  elements.sendButton.disabled = running || !elements.input.value.trim();
}

function showError(message) {
  elements.errorMessage.textContent = message;
  elements.errorBanner.hidden = false;
}

function hideError() {
  elements.errorBanner.hidden = true;
}

function closeSidebar() {
  elements.body.classList.remove("sidebar-open");
  elements.openSidebar.setAttribute("aria-expanded", "false");
}

function updateTitle(conversation, message) {
  if (conversation.title !== "New conversation") return;
  conversation.title = message.length > 38 ? `${message.slice(0, 38).trim()}…` : message;
}

async function runAssistant(message, conversation) {
  const assistant = { id: identifier(), role: "assistant", text: "", status: "streaming", activity: "Thinking…" };
  conversation.messages.push(assistant);
  state.controller = new AbortController();
  state.runningConversationId = conversation.id;
  setRunning(true);
  renderMessages({ scroll: true });

  try {
    for await (const event of transport.streamReply({
      conversationId: conversation.id,
      message,
      model: elements.modelSelect.value,
      signal: state.controller.signal,
    })) {
      if (event.type === "status") {
        assistant.activity = {
          thinking: "Thinking…",
          planning: "Choosing a source…",
          responding: "Responding…",
        }[event.status] ?? "Working…";
      } else if (event.type === "tool_start") {
        assistant.activity = {
          wikipedia_search: "Searching Wikipedia…",
          reddit_search: "Searching Reddit…",
        }[event.name] ?? "Using a tool…";
      } else if (event.type === "tool_end") {
        assistant.activity = "Reading sources…";
      } else if (event.type === "delta") {
        assistant.text += event.text;
      } else if (event.type === "done") {
        assistant.status = "complete";
      }
      if (state.activeId === conversation.id) renderMessages({ scroll: true });
    }
  } catch (error) {
    if (error.name === "AbortError") {
      assistant.status = "stopped";
      if (!assistant.text) assistant.text = "Response stopped.";
    } else {
      assistant.status = "error";
      if (!assistant.text) assistant.text = "The response could not be completed.";
      showError("The agent could not complete the response. You can retry it.");
    }
  } finally {
    state.controller = null;
    state.runningConversationId = null;
    setRunning(false);
    if (state.activeId === conversation.id) renderMessages({ scroll: true });
    elements.input.focus();
  }
}

function submitMessage(text) {
  const message = text.trim();
  if (!message || state.controller) return;

  hideError();
  const conversation = activeConversation();
  conversation.messages.push({ id: identifier(), role: "user", text: message, status: "complete" });
  updateTitle(conversation, message);
  elements.input.value = "";
  resizeInput();
  renderConversations();
  void runAssistant(message, conversation);
}

function retryResponse(messageId) {
  if (state.controller) return;
  const conversation = activeConversation();
  const index = conversation.messages.findIndex(({ id }) => id === messageId);
  const userMessage = [...conversation.messages.slice(0, index)].reverse().find(({ role }) => role === "user");
  if (!userMessage) return;
  conversation.messages.splice(index, 1);
  hideError();
  void runAssistant(userMessage.text, conversation);
}

function resizeInput() {
  elements.input.style.height = "auto";
  elements.input.style.height = `${Math.min(elements.input.scrollHeight, 160)}px`;
  elements.sendButton.disabled = Boolean(state.controller) || !elements.input.value.trim();
}

elements.composer.addEventListener("submit", (event) => {
  event.preventDefault();
  submitMessage(elements.input.value);
});

elements.input.addEventListener("input", resizeInput);
elements.input.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    elements.composer.requestSubmit();
  }
});

elements.stopButton.addEventListener("click", () => state.controller?.abort());
elements.dismissError.addEventListener("click", hideError);
elements.modelSelect.addEventListener("change", () => {
  localStorage.setItem("dexteroot.model", elements.modelSelect.value);
});

elements.newChat.addEventListener("click", async () => {
  if (state.controller) state.controller.abort();
  try {
    const conversation = await transport.createConversation();
    state.conversations.unshift(conversation);
    state.activeId = conversation.id;
    hideError();
    closeSidebar();
    renderConversations();
    renderMessages();
    elements.input.focus();
  } catch (error) {
    showError(error.message);
  }
});

elements.conversationList.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-conversation-id]");
  if (!button) return;
  try {
    const conversation = await transport.getConversation(button.dataset.conversationId);
    const index = state.conversations.findIndex(({ id }) => id === conversation.id);
    state.conversations[index] = conversation;
    state.activeId = conversation.id;
    closeSidebar();
    renderConversations();
    renderMessages({ scroll: true });
    setRunning(Boolean(state.controller));
  } catch (error) {
    showError(error.message);
  }
});

elements.messages.addEventListener("click", (event) => {
  const suggestion = event.target.closest("[data-suggestion]");
  if (suggestion) submitMessage(suggestion.dataset.suggestion);

  const retry = event.target.closest("[data-retry-message-id]");
  if (retry) retryResponse(retry.dataset.retryMessageId);
});

elements.openSidebar.addEventListener("click", () => {
  elements.body.classList.add("sidebar-open");
  elements.openSidebar.setAttribute("aria-expanded", "true");
  elements.closeSidebar.focus();
});
elements.closeSidebar.addEventListener("click", closeSidebar);
elements.sidebarScrim.addEventListener("click", closeSidebar);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeSidebar();
});

async function initialize() {
  elements.input.disabled = true;
  try {
    const [modelConfiguration, summaries] = await Promise.all([
      transport.listModels(),
      transport.listConversations(),
    ]);
    elements.modelSelect.replaceChildren(
      ...modelConfiguration.models.map(({ id, label }) => {
        const option = createElement("option", { text: label });
        option.value = id;
        return option;
      }),
    );
    const savedModel = localStorage.getItem("dexteroot.model");
    elements.modelSelect.value = modelConfiguration.models.some(({ id }) => id === savedModel)
      ? savedModel
      : modelConfiguration.default;

    const conversation = summaries.length
      ? await transport.getConversation(summaries[0].id)
      : await transport.createConversation();
    state.conversations = [conversation, ...summaries.filter(({ id }) => id !== conversation.id)];
    state.activeId = conversation.id;
    renderConversations();
    renderMessages();
  } catch (error) {
    showError(`Could not load conversations: ${error.message}`);
  } finally {
    elements.input.disabled = false;
    elements.modelSelect.disabled = false;
    resizeInput();
  }
}

void initialize();
