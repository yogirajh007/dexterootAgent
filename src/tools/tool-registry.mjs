export class ToolRegistry {
  #tools = new Map();

  constructor(tools = []) {
    for (const tool of tools) {
      if (!tool?.name || this.#tools.has(tool.name)) throw new Error(`Invalid or duplicate tool: ${tool?.name}`);
      this.#tools.set(tool.name, tool);
    }
  }

  definitions(names) {
    return names.map((name) => {
      const tool = this.#tools.get(name);
      if (!tool) throw new Error(`Unknown tool: ${name}`);
      return {
        type: "function",
        function: {
          name: tool.name,
          description: tool.description,
          parameters: tool.parameters,
        },
      };
    });
  }

  async execute(name, input, { signal } = {}) {
    const tool = this.#tools.get(name);
    if (!tool) throw new Error(`Unknown tool: ${name}`);
    return tool.execute(input, { signal });
  }
}
