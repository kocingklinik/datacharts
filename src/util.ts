import chroma from "chroma-js";
import type { App, Editor, TFile } from "obsidian";
import type { ChartPluginSettings } from "src/constants/settingsConstants";
import type Renderer from "src/chartRenderer";

export function generateInnerColors(colors: string[], alpha = 0.25) {
    if(typeof alpha != 'number') throw "Provided alpha value is not a number"
    return colors.map((color: string) => chroma(color.trim()).alpha(alpha).hex());
}

export function renderError(error: any, el: HTMLElement) {
    const errorEl = el.createDiv({ cls: "chart-error" });
    errorEl.createEl("b", { text: "Couldn't render Chart:" });
    errorEl.createEl("pre").createEl("code", { text: error.toString?.() ?? error });
    errorEl.createEl("hr");
    errorEl.createEl("span").innerHTML = "You might also want to look for further Errors in the Console: Press <kbd>CTRL</kbd> + <kbd>SHIFT</kbd> + <kbd>I</kbd> to open it.";
}

export function base64ToArrayBuffer(base64: string) {
    var binary_string = window.atob(base64);
    var len = binary_string.length;
    var bytes = new Uint8Array(len);
    for (var i = 0; i < len; i++) {
        bytes[i] = binary_string.charCodeAt(i);
    }
    return bytes.buffer;
}

export async function saveImageToVaultAndPaste(editor: Editor, app: App, renderer: Renderer, source: TFile, settings: ChartPluginSettings) {
    const image = await renderer.imageRenderer(editor.getSelection(), settings.imageSettings);
    console.log("image converted")
    const file = await app.vault.createBinary(
        //@ts-ignore
        await app.vault.getAvailablePathForAttachments(`Chart ${new Date().toDateString()}`, settings.imageSettings.format.split('/').last(), source),
        base64ToArrayBuffer(image)
    );
    console.log("Image saved")

    editor.replaceSelection(app.fileManager.generateMarkdownLink(file, source.path));
}

export interface ChartError {
    type: 'parse' | 'validation' | 'file' | 'render';
    message: string;
    details?: string;
    suggestions?: string[];
}

export function createChartError(
    type: ChartError['type'],
    message: string,
    details?: string,
    suggestions?: string[]
): ChartError {
    return { type, message, details, suggestions };
}

export function renderChartError(error: ChartError | Error, el: HTMLElement) {
    const errorEl = el.createDiv({ cls: "chart-error" });
    
    if ('type' in error) {
        // ChartError
        errorEl.createEl("b", { text: `Chart ${error.type} Error:` });
        errorEl.createEl("p", { text: error.message });
        
        if (error.details) {
            errorEl.createEl("pre").createEl("code", { text: error.details });
        }
        
        if (error.suggestions && error.suggestions.length > 0) {
            const suggestions = errorEl.createEl("div", { cls: "chart-error-suggestions" });
            suggestions.createEl("b", { text: "Suggestions:" });
            const ul = suggestions.createEl("ul");
            error.suggestions.forEach(s => ul.createEl("li", { text: s }));
        }
    } else {
        // Generic Error
        errorEl.createEl("b", { text: "Chart Error:" });
        errorEl.createEl("pre").createEl("code", { text: error.toString?.() ?? error });
    }
    
    errorEl.createEl("hr");
    errorEl.createEl("span").innerHTML = 
        "Check the Console for more details: <kbd>CTRL</kbd> + <kbd>SHIFT</kbd> + <kbd>I</kbd>";
}