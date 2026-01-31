import {
  MarkdownView,
  Plugin,
  parseYaml,
  Menu,
  Editor,
  View,
  Notice,
  MarkdownPostProcessorContext,
} from 'obsidian';

import Renderer from './chartRenderer';
import {
  ChartPluginSettings,
  DEFAULT_SETTINGS,
} from './constants/settingsConstants';
import { ChartSettingTab } from './ui/settingsTab';
import { CreationHelperModal } from './ui/creationHelperModal';
import { addIcons } from 'src/ui/icons';
import { chartFromTable } from 'src/chartFromTable';
import { renderError, renderChartError, saveImageToVaultAndPaste } from 'src/util';

export default class ChartPlugin extends Plugin {
  settings: ChartPluginSettings;
  renderer: Renderer;

  postprocessor = async (
    content: string,
    el: HTMLElement,
    ctx: MarkdownPostProcessorContext
  ) => {
    let data;
    try {
      data = await parseYaml(content.replace(/	/g, '    '));
    } catch (error) {
      renderChartError(error, el);
      return;
    }
    
    // Import validation function
    const { validateFileConfig } = await import('./csvParser');
    const validation = validateFileConfig(data);
    
    // Check for validation errors
    if (validation.error) {
      renderError(validation.error, el);
      return;
    }
    
    // Mode-specific validation
    if (validation.mode === 'manual') {
      if (!data || !data.type || !data.labels || !data.series) {
        renderError('Manual charts require: type, labels, and series', el);
        return;
      }
      
      // Additional validation for scatter/bubble
      if (data.type === 'scatter' || data.type === 'bubble') {
        try {
          // Validate each series data
          for (let i = 0; i < data.series.length; i++) {
            const series = data.series[i];
            if (!series.data || !Array.isArray(series.data)) {
              throw new Error(`Series ${i} must have a data array`);
            }
            
            // Check data format
            for (let j = 0; j < series.data.length; j++) {
              const point = series.data[j];
              
              if (typeof point !== 'object' || point === null) {
                throw new Error(`Series ${i}, point ${j}: Expected object like {x: number, y: number${data.type === 'bubble' ? ', r: number' : ''}}`);
              }
              
              if (typeof point.x !== 'number' || isNaN(point.x)) {
                throw new Error(`Series ${i}, point ${j}: Invalid x value. Expected number, got ${typeof point.x}`);
              }
              
              if (typeof point.y !== 'number' || isNaN(point.y)) {
                throw new Error(`Series ${i}, point ${j}: Invalid y value. Expected number, got ${typeof point.y}`);
              }
              
              if (data.type === 'bubble') {
                if (typeof point.r !== 'number' || isNaN(point.r)) {
                  throw new Error(`Series ${i}, point ${j}: Invalid r value. Expected number, got ${typeof point.r}`);
                }
                if (point.r < 0) {
                  throw new Error(`Series ${i}, point ${j}: Radius must be non-negative, got ${point.r}`);
                }
              }
            }
          }
        } catch (error) {
          renderError(`Data validation error: ${error.message}`, el);
          return;
        }
      }
      
      // Validation for sankey
      if (data.type === 'sankey') {
        try {
          for (let i = 0; i < data.series.length; i++) {
            const series = data.series[i];
            if (!series.data || !Array.isArray(series.data)) {
              throw new Error(`Series ${i} must have a data array`);
            }
            
            for (let j = 0; j < series.data.length; j++) {
              const item = series.data[j];
              
              if (!Array.isArray(item) || item.length !== 3) {
                throw new Error(`Series ${i}, item ${j}: Sankey data must be array of [from, flow, to]. Got: ${JSON.stringify(item)}`);
              }
              
              if (typeof item[0] !== 'string' && typeof item[0] !== 'number') {
                throw new Error(`Series ${i}, item ${j}: 'from' must be string or number`);
              }
              
              if (typeof item[1] !== 'number' || isNaN(item[1])) {
                throw new Error(`Series ${i}, item ${j}: 'flow' must be a number`);
              }
              
              if (typeof item[2] !== 'string' && typeof item[2] !== 'number') {
                throw new Error(`Series ${i}, item ${j}: 'to' must be string or number`);
              }
            }
          }
        } catch (error) {
          renderError(`Sankey validation error: ${error.message}`, el);
          return;
        }
      }
    } else if (validation.mode === 'csv') {
      if (!data.type) {
        renderError('CSV charts require: type', el);
        return;
      }
    } else if (validation.mode === 'table') {
      if (!data.type || !data.id) {
        renderError('Table charts require: type and id', el);
        return;
      }
    }
    
    if (data.bestFit === true && data.type === 'line') {
      if (data.bestFitNumber != undefined) {
        var x = data.series[Number(data.bestFitNumber)].data;
      } else {
        // Default to line 0
        var x = data.series[0].data;
      }

      let y = data.labels;
      let outX = 0;
      let outY = 0;
      let outX2 = 0;
      let outXY = 0;

      for (let i = 0; i < x.length; ++i) {
        outX = outX + x[i];
        outY = outY + y[i];
        outX2 = outX2 + x[i] * x[i];
        outXY = outXY + x[i] * y[i];
      }
      let gradient =
        (x.length * outXY - outY * outX) / (x.length * outX2 - outX * outX);
      let intercept = (outY - gradient * outX) / x.length;

      // Form points from equation
      let YVals = [];
      for (let i = 0; i < y.length; ++i) {
        YVals.push((y[i] - intercept) / gradient);
      }

      if (data.bestFitTitle != undefined && data.bestFitTitle != 'undefined') {
        var title = String(data.bestFitTitle);
      } else {
        var title = 'Line of Best Fit';
      }
      // Create line
      data.series.push({
        title: title,
        data: YVals,
      });
    }
    await this.renderer.renderFromYaml(data, el, ctx);
  };

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  async onload() {
    console.log('loading plugin: Charts');

    await this.loadSettings();

    addIcons();

    this.renderer = new Renderer(this);

    //@ts-ignore
    window.renderChart = this.renderer.renderRaw;

    this.addSettingTab(new ChartSettingTab(this.app, this));

    this.addCommand({
      id: 'creation-helper',
      name: 'Insert new Chart',
      checkCallback: (checking: boolean) => {
        let leaf = this.app.workspace.activeLeaf;
        if (leaf.view instanceof MarkdownView) {
          if (!checking) {
            new CreationHelperModal(
              this.app,
              leaf.view,
              this.settings,
              this.renderer
            ).open();
          }
          return true;
        }
        return false;
      },
    });

    this.addCommand({
      id: 'chart-from-table-column',
      name: 'Create Chart from Table (Column oriented Layout)',
      editorCheckCallback: (checking: boolean, editor: Editor, view: View) => {
        let selection = editor.getSelection();
        if (
          view instanceof MarkdownView &&
          selection.split('\n').length >= 3 &&
          selection.split('|').length >= 2
        ) {
          if (!checking) {
            chartFromTable(editor, 'columns');
          }
          return true;
        }
        return false;
      },
    });

    this.addCommand({
      id: 'chart-from-table-row',
      name: 'Create Chart from Table (Row oriented Layout)',
      editorCheckCallback: (checking: boolean, editor: Editor, view: View) => {
        if (
          view instanceof MarkdownView &&
          editor.getSelection().split('\n').length >= 3 &&
          editor.getSelection().split('|').length >= 2
        ) {
          if (!checking) {
            chartFromTable(editor, 'rows');
          }
          return true;
        }
        return false;
      },
    });

    this.addCommand({
      id: 'chart-to-svg',
      name: 'Create Image from Chart',
      editorCheckCallback: (checking: boolean, editor: Editor, view: View) => {
        if (
          view instanceof MarkdownView &&
          editor.getSelection().startsWith('```chart') &&
          editor.getSelection().endsWith('```')
        ) {
          if (!checking) {
            new Notice('Rendering Chart...');
            saveImageToVaultAndPaste(
              editor,
              this.app,
              this.renderer,
              view.file,
              this.settings
            );
          }
          return true;
        }
        return false;
      },
    });

    this.registerMarkdownCodeBlockProcessor('chart', this.postprocessor);
    this.registerMarkdownCodeBlockProcessor(
      'advanced-chart',
      async (data, el) => this.renderer.renderRaw(await JSON.parse(data), el)
    );

    // Remove this ignore when the obsidian package is updated on npm
    // Editor mode
    // @ts-ignore
    this.registerEvent(
      this.app.workspace.on(
        'editor-menu',
        (menu: Menu, _: Editor, view: MarkdownView) => {
          if (view && this.settings.contextMenu) {
            menu.addItem((item) => {
              item
                .setTitle('Insert Chart')
                .setIcon('chart')
                .onClick((_) => {
                  new CreationHelperModal(
                    this.app,
                    view,
                    this.settings,
                    this.renderer
                  ).open();
                });
            });
          }
        }
      )
    );
  }

  onunload() {
    console.log('unloading plugin: Charts');
  }
}
