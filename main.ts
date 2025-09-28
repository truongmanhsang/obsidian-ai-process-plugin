import {
  Plugin,
  MarkdownView,
  Notice,
  PluginSettingTab,
  Setting,
  TFile,
  TFolder, App
} from "obsidian";

interface PluginSettings {
  apiKey: string;
  model: string;
  systemPrompt: string;
  userPrompt: string;
  temperature: number;
  maxTokens: number;
  autoScan: boolean;
  scanWholeVault: boolean;
  scanFolderPath: string;
}

const getCurrentDate = () => {
    const today = new Date();
    return today.toISOString().split('T')[0];
};

const DEFAULT_SETTINGS: PluginSettings = {
  apiKey: "",
  model: "deepseek/deepseek-r1:free",
  systemPrompt: "",
  userPrompt: "",
  temperature: 0.1,
  maxTokens: 5000,
  autoScan: false,
  scanWholeVault: true,
  scanFolderPath: "",
};

export default class RouterProcessPlugin extends Plugin {
  settings: PluginSettings;

  async onload() {
    console.log("Loading RouterProcessPlugin");
    await this.loadSettings();

    this.addRibbonIcon("bot", "Process Note", async () => {
      await this.processCurrentNote();
    });

    this.addSettingTab(new RouterProcessSettingTab(this.app, this));

    if (this.settings.autoScan) {
      await this.scanAndProcessAllNotes();
    }
  }

  async processCurrentNote() {
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (!view || !view.file) {
      new Notice("No active markdown note to process");
      return;
    }

    if (!this.settings.apiKey) {
      new Notice("API key not set in plugin settings");
      return;
    }

    new Notice("Processing current note...");

    const origContent = view.editor.getValue();

    try {
      const response = await this.callOpenRouterAPI(origContent);
      const newContent = response + "\n\n#processed";
      view.editor.setValue(newContent);
      new Notice("Note processed successfully!");
    } catch (e) {
      new Notice("Error processing note: " + e);
    }
  }

  async scanAndProcessAllNotes() {
    new Notice("Auto scanning notes...");

    let files: TFile[] = [];

    if (this.settings.scanWholeVault) {
      files = this.app.vault.getMarkdownFiles();
    } else if (this.settings.scanFolderPath.trim()) {
      const folder = this.app.vault.getAbstractFileByPath(
        this.settings.scanFolderPath
      );
      if (folder instanceof TFolder) {
        files = this.getMarkdownFilesInFolder(folder);
      } else {
        new Notice(`Folder not found: ${this.settings.scanFolderPath}`);
        return;
      }
    } else {
      new Notice("Folder path is empty");
      return;
    }

    for (const file of files) {
      const content = await this.app.vault.read(file);
      if (!content.includes("#processed")) {
        new Notice(`Processing ${file.name}...`);
        try {
          const response = await this.callOpenRouterAPI(content);
          await this.app.vault.modify(file, response + "\n#processed");
          new Notice(`${file.name} processed`);
        } catch (e) {
          new Notice(`Error processing ${file.name}: ${e}`);
        }
      }
    }
    new Notice("Auto scan completed");
  }

  getMarkdownFilesInFolder(folder: TFolder): TFile[] {
    let mdFiles: TFile[] = [];
    for (const child of folder.children) {
      if (child instanceof TFile && child.extension === "md") {
        mdFiles.push(child);
      } else if (child instanceof TFolder) {
        mdFiles = mdFiles.concat(this.getMarkdownFilesInFolder(child));
      }
    }
    return mdFiles;
  }

  async callOpenRouterAPI(content: string): Promise<string> {
    const body = {
      model: this.settings.model || "deepseek/deepseek-r1:free",
      messages: [
        {
          role: "system",
          content: this.settings.systemPrompt,
        },
        {
          role: "user",
          content: `CURRENT_DATE in YYYY-MM-DD: "${getCurrentDate()}"\n\n${this.settings.userPrompt}\n\n${content}`,
        },
      ],
      temperature: this.settings.temperature || 0.1,
      max_tokens: this.settings.maxTokens || 5000,
    };

    const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.settings.apiKey}`,
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) throw new Error(`API error: ${res.statusText}`);

    const json = await res.json();

    if (
      json.choices &&
      json.choices.length > 0 &&
      json.choices[0].message &&
      json.choices[0].message.content
    ) {
      return json.choices[0].message.content as string;
    } else {
      throw new Error("API response format unexpected");
    }
  }

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }
}

class RouterProcessSettingTab extends PluginSettingTab {
  plugin: RouterProcessPlugin;

  constructor(app: App, plugin: RouterProcessPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    containerEl.createEl("h2", { text: "Obsidian AI Process Plugin Settings" });

    new Setting(containerEl)
      .setName("API Key")
      .setDesc("Your API key for openrouter.ai calls")
      .addText((text) =>
        text
          .setPlaceholder("Enter API key")
          .setValue(this.plugin.settings.apiKey)
          .onChange(async (value) => {
            this.plugin.settings.apiKey = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Model")
      .setDesc("Model type to use (e.g. deepseek/deepseek-r1:free)")
      .addText((text) =>
        text
          .setPlaceholder("Enter model type")
          .setValue(this.plugin.settings.model)
          .onChange(async (value) => {
            this.plugin.settings.model = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("System Prompt")
      .setDesc("System prompt sent with the API call")
      .addTextArea((textArea) =>
        textArea
          .setPlaceholder("Enter system prompt")
          .setValue(this.plugin.settings.systemPrompt)
          .onChange(async (value) => {
            this.plugin.settings.systemPrompt = value;
            await this.plugin.saveSettings();
          })
          .then(textArea => {
            textArea.inputEl.rows = 6;
            textArea.inputEl.style.width = "100%";
            textArea.inputEl.style.resize = "vertical";
            textArea.inputEl.style.fontFamily = "monospace";
          })
      );

    new Setting(containerEl)
      .setName("User Prompt")
      .setDesc("User prompt sent with the API call")
      .addTextArea((textArea) =>
        textArea
          .setPlaceholder("Enter user prompt")
          .setValue(this.plugin.settings.userPrompt)
          .onChange(async (value) => {
            this.plugin.settings.userPrompt = value;
            await this.plugin.saveSettings();
          })
          .then(textArea => {
            textArea.inputEl.rows = 6;
            textArea.inputEl.style.width = "100%";
            textArea.inputEl.style.resize = "vertical";
            textArea.inputEl.style.fontFamily = "monospace";
          })
      );

    new Setting(containerEl)
      .setName("Temperature")
      .setDesc("Temperature parameter for the API call (0.0 - 2.0)")
      .addText((text) =>
        text
          .setPlaceholder("0.1")
          .setValue(this.plugin.settings.temperature.toString())
          .onChange(async (value) => {
            const num = parseFloat(value);
            if (!isNaN(num)) {
              this.plugin.settings.temperature = num;
              await this.plugin.saveSettings();
            }
          })
      );

    new Setting(containerEl)
      .setName("Max Tokens")
      .setDesc("Max tokens for the API call")
      .addText((text) =>
        text
          .setPlaceholder("5000")
          .setValue(this.plugin.settings.maxTokens.toString())
          .onChange(async (value) => {
            const num = parseInt(value);
            if (!isNaN(num)) {
              this.plugin.settings.maxTokens = num;
              await this.plugin.saveSettings();
            }
          })
      );

    new Setting(containerEl)
      .setName("Auto Scan")
      .setDesc("Automatically scan notes on load")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.autoScan)
          .onChange(async (value) => {
            this.plugin.settings.autoScan = value;
            await this.plugin.saveSettings();
            this.display();
            if (value) {
              this.plugin.scanAndProcessAllNotes();
            }
          })
      );

    if (this.plugin.settings.autoScan) {
      new Setting(containerEl)
        .setName("Scan Whole Vault")
        .setDesc("If disabled, scan only a specific folder")
        .addToggle((toggle) =>
          toggle
            .setValue(this.plugin.settings.scanWholeVault)
            .onChange(async (value) => {
              this.plugin.settings.scanWholeVault = value;
              await this.plugin.saveSettings();
              this.display();
            })
        );

      if (!this.plugin.settings.scanWholeVault) {
        new Setting(containerEl)
          .setName("Folder Path")
          .setDesc("Relative path to folder to scan (e.g. 'Notes/Projects')")
          .addText((text) =>
            text
              .setPlaceholder("Folder path")
              .setValue(this.plugin.settings.scanFolderPath)
              .onChange(async (value) => {
                this.plugin.settings.scanFolderPath = value;
                await this.plugin.saveSettings();
              })
          );
      }
    }
  }
}
