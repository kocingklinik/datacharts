import { Chart, ChartConfiguration, SankeyControllerDatasetOptions, registerables } from 'chart.js';
import { SankeyController, Flow } from 'chartjs-chart-sankey';
import './date-adapter/chartjs-adapter-moment.esm.js';
import { MarkdownPostProcessorContext, MarkdownRenderChild, parseYaml, TFile } from 'obsidian';
import { generateInnerColors, renderError } from 'src/util';
import type { ImageOptions, BubbleScaleType } from './constants/settingsConstants';
import { getBubbleScaleRange } from './constants/settingsConstants';
import type ChartPlugin from 'src/main';
import { generateTableData } from 'src/chartFromTable';
import { parseCSVFile, validateCSVConfig } from 'src/csvParser';
import annotationPlugin from 'chartjs-plugin-annotation'

Chart.register(...registerables, annotationPlugin, SankeyController, Flow);

/**
 * Validate and scale scatter/bubble data
 */
function validateAndScaleScatterBubbleData(
    data: any[], 
    isBubble: boolean, 
    bubbleScale?: BubbleScaleType
): any[] {
    if (!Array.isArray(data) || data.length === 0) {
        throw new Error(`${isBubble ? 'Bubble' : 'Scatter'} chart data must be a non-empty array`);
    }

    for (let i = 0; i < data.length; i++) {
        const point = data[i];
        
        if (typeof point !== 'object' || point === null) {
            throw new Error(`Invalid data format at index ${i}`);
        }
        
        if (typeof point.x !== 'number' || isNaN(point.x)) {
            throw new Error(`Invalid x value at index ${i}`);
        }
        
        if (typeof point.y !== 'number' || isNaN(point.y)) {
            throw new Error(`Invalid y value at index ${i}`);
        }
        
        if (isBubble) {
            if (typeof point.r !== 'number' || isNaN(point.r)) {
                throw new Error(`Invalid r value at index ${i}`);
            }
            if (point.r < 0) {
                throw new Error(`Invalid r value at index ${i}. Must be non-negative`);
            }
        }
    }

    if (!isBubble) {
        return data;
    }

    // Scale bubble radius
    const rValues = data.map(d => d.r);
    const rMin = Math.min(...rValues);
    const rMax = Math.max(...rValues);
    
    if (rMin === rMax) {
        const range = getBubbleScaleRange(bubbleScale);
        const midRadius = (range.min + range.max) / 2;
        return data.map(d => ({
            x: d.x,
            y: d.y,
            r: midRadius,
            _originalR: d.r
        }));
    }
    
    const range = getBubbleScaleRange(bubbleScale);
    
    return data.map(d => {
        const normalized = (d.r - rMin) / (rMax - rMin);
        const scaledR = range.min + (normalized * (range.max - range.min));
        
        return {
            x: d.x,
            y: d.y,
            r: scaledR,
            _originalR: d.r
        };
    });
}

export default class Renderer {
    plugin: ChartPlugin;

    constructor(plugin: ChartPlugin) {
        this.plugin = plugin;
    }

async datasetPrep(yaml: any, el: HTMLElement, themeColors = false): Promise<{ chartOptions: ChartConfiguration; width: string; }> {
    let datasets = [];
    
    await new Promise(resolve => setTimeout(resolve, 10));
    
    if (yaml.file || yaml.id) {
        // File data will be loaded in ChartRenderChild
    } else if (!yaml.id) {
        const colors = [];
        if (this.plugin.settings.themeable || themeColors) {
            let i = 1;
            while (true) {
                let color = getComputedStyle(el).getPropertyValue(`--chart-color-${i}`);
                if (color) {
                    colors.push(color);
                    i++;
                } else {
                    break;
                }
            }
        }
        
        const defaultColors = colors.length ? colors : this.plugin.settings.colors;
        
        for (let i = 0; yaml.series.length > i; i++) {
            const {title, ...rest} = yaml.series[i];
            
            // Validate and scale scatter/bubble data
            let processedData = rest.data;
            if (yaml.type === 'scatter') {
                processedData = validateAndScaleScatterBubbleData(rest.data, false, yaml.bubbleScale);
            } else if (yaml.type === 'bubble') {
                processedData = validateAndScaleScatterBubbleData(rest.data, true, yaml.bubbleScale);
            }
            
            const dataset = {
                label: title ?? "",
                backgroundColor: yaml.labelColors ? colors.length ? generateInnerColors(colors, yaml.transparency) : generateInnerColors(this.plugin.settings.colors, yaml.transparency) : colors.length ? generateInnerColors(colors, yaml.transparency)[i] : generateInnerColors(this.plugin.settings.colors, yaml.transparency)[i],
                borderColor: yaml.labelColors ? colors.length ? colors : this.plugin.settings.colors : colors.length ? colors[i] : this.plugin.settings.colors[i],
                borderWidth: 1,
                fill: yaml.fill ? yaml.stacked ? i == 0 ? 'origin' : '-1' : true : false,
                tension: yaml.tension ?? 0,
                ...rest,
                data: processedData,
            };
            
            if (yaml.type === 'sankey') {
                const nodeColorMap = new Map<string, string>();
                let colorIndex = 0;
                
                if (dataset.data && Array.isArray(dataset.data)) {
                    dataset.data.forEach((item: any) => {
                        if (Array.isArray(item) && item.length === 3) {
                            const from = item[0];
                            const to = item[2];
                            
                            if (!nodeColorMap.has(from)) {
                                nodeColorMap.set(from, defaultColors[colorIndex % defaultColors.length]);
                                colorIndex++;
                            }
                            if (!nodeColorMap.has(to)) {
                                nodeColorMap.set(to, defaultColors[colorIndex % defaultColors.length]);
                                colorIndex++;
                            }
                        }
                    });
                }
                
                if (dataset.colorFrom) {
                    (dataset as SankeyControllerDatasetOptions).colorFrom = (c) => 
                        yaml.series[i].colorFrom?.[c.dataset.data[c.dataIndex].from] 
                        ?? nodeColorMap.get(c.dataset.data[c.dataIndex].from)
                        ?? defaultColors[c.dataIndex % defaultColors.length];
                } else {
                    (dataset as SankeyControllerDatasetOptions).colorFrom = (c) => 
                        nodeColorMap.get(c.dataset.data[c.dataIndex].from) ?? defaultColors[c.dataIndex % defaultColors.length];
                }
                
                if (dataset.colorTo) {
                    (dataset as SankeyControllerDatasetOptions).colorTo = (c) => 
                        yaml.series[i].colorTo?.[c.dataset.data[c.dataIndex].to] 
                        ?? nodeColorMap.get(c.dataset.data[c.dataIndex].to)
                        ?? defaultColors[c.dataIndex % defaultColors.length];
                } else {
                    (dataset as SankeyControllerDatasetOptions).colorTo = (c) => 
                        nodeColorMap.get(c.dataset.data[c.dataIndex].to) ?? defaultColors[c.dataIndex % defaultColors.length];
                }
            }
            
            datasets.push(dataset);
        }
    }

    let time = yaml.time ? { type: 'time', time: { unit: yaml.time } } : null

    let labels = yaml.labels;

    const gridColor = getComputedStyle(el).getPropertyValue('--background-modifier-border') || 'rgba(128, 128, 128, 0.2)';
    const textColor = yaml.textColor || getComputedStyle(el).getPropertyValue('--text-muted') || getComputedStyle(el).getPropertyValue('--text-normal') || '#888888';
    const fontFamily = getComputedStyle(el).getPropertyValue('--font-text') || getComputedStyle(el).getPropertyValue('--mermaid-font') || 'sans-serif';

    let chartOptions: ChartConfiguration;

    Chart.defaults.color = textColor;
    Chart.defaults.font.family = fontFamily;

    if (yaml.type == 'radar' || yaml.type == 'polarArea') {
        (chartOptions as ChartConfiguration<"polarArea" | "radar">) = {
            type: yaml.type,
            data: {
                labels,
                datasets
            },
            options: {
                animation: {
                    duration: 0
                },

                plugins: {
                    legend: {
                        display: yaml.legend ?? true,
                        position: yaml.legendPosition ?? "top",
                    },
                },

                layout: {
                    padding: yaml.padding
                },
                scales: {
                    //@ts-ignore
                    r: {
                        ...time,
                        grid: { color: gridColor },
                        beginAtZero: yaml.beginAtZero,
                        max: yaml.rMax,
                        min: yaml.rMin,
                        ticks: {
                            backdropColor: gridColor
                        }
                    },
                },
            }
        };
    } else if (yaml.type == 'bar' || yaml.type == 'line') {
        (chartOptions as ChartConfiguration<"bar" | "line">) = {
            type: yaml.type,
            data: {
                labels,
                datasets
            },
            options: {
                animation: {
                    duration: 0
                },
                plugins: {
                    legend: {
                        display: yaml.legend ?? true,
                        position: yaml.legendPosition ?? "top",
                    },
                },
                layout: {
                    padding: yaml.padding
                },
                indexAxis: yaml.indexAxis,
                spanGaps: yaml.spanGaps,
                scales: {
                    y: {
                        min: yaml.yMin,
                        max: yaml.yMax,
                        reverse: yaml.yReverse,
                        ticks: {
                            display: yaml.yTickDisplay,
                            padding: yaml.yTickPadding
                        },
                        display: yaml.yDisplay,
                        stacked: yaml.stacked,
                        beginAtZero: yaml.beginAtZero,
                        grid: { color: gridColor },
                        title: {
                            display: yaml.yTitle,
                            text: yaml.yTitle
                        }
                    },
                    //@ts-ignore
                    x: {
                        ...time,
                        min: yaml.xMin,
                        max: yaml.xMax,
                        reverse: yaml.xReverse,
                        ticks: {
                            display: yaml.xTickDisplay,
                            padding: yaml.xTickPadding
                        },
                        display: yaml.xDisplay,
                        stacked: yaml.stacked,
                        beginAtZero: yaml.xBeginAtZero,
                        grid: { color: gridColor },
                        title: {
                            display: yaml.xTitle,
                            text: yaml.xTitle
                        }
                    }
                },
            }
        };
    } else if (yaml.type === 'bubble' || yaml.type === 'scatter') {
        (chartOptions as ChartConfiguration<"bubble" | "scatter">) = {
            type: yaml.type,
            data: {
                labels,
                datasets
            },
            options: {
                animation: {
                    duration: 0
                },
                plugins: {
                    legend: {
                        display: yaml.legend ?? true,
                        position: yaml.legendPosition ?? "top",
                    },
                    tooltip: {
                        callbacks: {
                            label: function(context: any) {
                                const label = context.dataset.label || '';
                                const point = context.parsed;
                                const originalData = context.raw;
                                
                                if (yaml.type === 'bubble') {
                                    if (originalData._originalR !== undefined) {
                                        return `${label}: (${point.x.toFixed(2)}, ${point.y.toFixed(2)}) - Size: ${originalData._originalR.toFixed(2)}`;
                                    }
                                    return `${label}: (${point.x.toFixed(2)}, ${point.y.toFixed(2)}) - Radius: ${point.r?.toFixed(2) || 'N/A'}`;
                                } else {
                                    return `${label}: (${point.x.toFixed(2)}, ${point.y.toFixed(2)})`;
                                }
                            }
                        }
                    }
                },
                layout: {
                    padding: yaml.padding
                },
                spanGaps: yaml.spanGaps,
                scales: {
                    y: {
                        min: yaml.yMin,
                        max: yaml.yMax,
                        reverse: yaml.yReverse,
                        ticks: {
                            display: yaml.yTickDisplay,
                            padding: yaml.yTickPadding
                        },
                        display: yaml.yDisplay,
                        beginAtZero: yaml.beginAtZero,
                        grid: { color: gridColor },
                        title: {
                            display: yaml.yTitle,
                            text: yaml.yTitle
                        }
                    },
                    //@ts-ignore
                    x: {
                        ...time,
                        min: yaml.xMin,
                        max: yaml.xMax,
                        reverse: yaml.xReverse,
                        ticks: {
                            display: yaml.xTickDisplay,
                            padding: yaml.xTickPadding
                        },
                        display: yaml.xDisplay,
                        beginAtZero: yaml.xBeginAtZero,
                        grid: { color: gridColor },
                        title: {
                            display: yaml.xTitle,
                            text: yaml.xTitle
                        }
                    }
                },
            }
        };
    } else if (yaml.type === 'sankey') {
        datasets = datasets.map(dataset => {
            return {
                ...dataset,
                data: dataset.data.map((item: object | any[]) => 
                    Array.isArray(item) && item.length === 3 ?
                    {
                        from: item[0],
                        flow: item[1],
                        to: item[2],
                    } : item
                )
            }
        }) as ChartConfiguration<'sankey'>['data']['datasets'];
        
        (chartOptions as ChartConfiguration<'sankey'>) = {
            type: yaml.type,
            data: {
                labels,
                datasets,
            },
            options: {
                animation: {
                    duration: 0
                },
                plugins: {
                    legend: {
                        display: yaml.legend ?? true,
                        position: yaml.legendPosition ?? "top",
                    },
                },
                layout: {
                    padding: yaml.padding
                },
            }
        }
    } else {
        // Pie, Doughnut
        (chartOptions as ChartConfiguration<"pie" | "doughnut">) = {
            type: yaml.type,
            data: {
                labels,
                datasets
            },
            options: {
                animation: {
                    duration: 0
                },
                plugins: {
                    legend: {
                        display: yaml.legend ?? true,
                        position: yaml.legendPosition ?? "top",
                    },
                },
                layout: {
                    padding: yaml.padding
                },
                //@ts-ignore
                spanGaps: yaml.spanGaps,
            }
        };
    }
    return { chartOptions, width: yaml.width };
}

    async imageRenderer(yaml: string, options: ImageOptions): Promise<string> {
        const delay = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));
        const destination = document.createElement('canvas');
        const destinationContext = destination.getContext("2d");

        const chartOptions = await this.datasetPrep(await parseYaml(yaml.replace("```chart", "").replace("```", "").replace(/\t/g, '    ')), document.body);

        new Chart(destinationContext, chartOptions.chartOptions);

        document.body.append(destination);
        await delay(250);
        const dataurl = destination.toDataURL(options.format, options.quality);
        document.body.removeChild(destination);

        return dataurl.substring(dataurl.indexOf(',') + 1);
    }

    renderRaw(data: any, el: HTMLElement): Chart | null {
        const destination = el.createEl('canvas');

        if (data.chartOptions) {
            try {
                let chart = new Chart(destination.getContext("2d"), data.chartOptions);
                destination.parentElement.style.width = data.width ?? "100%";
                destination.parentElement.style.margin = "auto";
                return chart;
            } catch (error) {
                renderError(error, el);
                return null;
            }
        } else {
            try {
                let chart = new Chart(destination.getContext("2d"), data);
                return chart;
            } catch (error) {
                renderError(error, el);
                return null;
            }
        }
    }

    async renderFromYaml(yaml: any, el: HTMLElement, ctx: MarkdownPostProcessorContext) {
        this.plugin.app.workspace.onLayoutReady(() => ctx.addChild(new ChartRenderChild(yaml, el, this, ctx.sourcePath)));
    }
}

class ChartRenderChild extends MarkdownRenderChild {
    data: any;
    chart: null | Chart;
    renderer: Renderer;
    ownPath: string;
    el: HTMLElement;
    fileRef: TFile | null;
    mode: 'csv' | 'table' | 'manual';
    _updateColorTimeout: NodeJS.Timeout | null = null;
    _reloadTimeout: NodeJS.Timeout | null = null;
    _lastReloadTime: number = 0;
    _cachedTableContent: string | null = null;
    _isUnloaded: boolean = false;
    _lastDataStructure: string | null = null;

    constructor(data: any, el: HTMLElement, renderer: Renderer, ownPath: string) {
        super(el);
        this.el = el;
        this.data = data;
        this.renderer = renderer;
        this.ownPath = ownPath;
        this.fileRef = null;
        this.mode = 'manual';
        this.changeHandler = this.changeHandler.bind(this);
        this.reload = this.reload.bind(this);
    }

    async findFileForWatch(): Promise<TFile | null> {
        if (!this.data.file) return null;
        
        const { findCSVFile } = await import('src/csvParser');
        return await findCSVFile(
            this.renderer.plugin.app,
            this.data.file,
            this.ownPath
        );
    }

    async onload() {
        this._isUnloaded = false;

        try {
            const { validateFileConfig } = await import('src/csvParser');
            const validation = validateFileConfig(this.data);
            
            if (validation.error) {
                throw new Error(validation.error);
            }
            
            this.mode = validation.mode;
            
            const data = await this.renderer.datasetPrep(this.data, this.el);
            let x: any = {};
            
            if (this.mode === 'csv') {
                try {
                    const { parseCSVFile } = await import('src/csvParser');
                    
                    const csvData = await parseCSVFile(
                        this.renderer.plugin.app,
                        this.data.file,
                        this.data.layout ?? 'columns',
                        this.data.select,
                        this.ownPath,
                        this.data.type,
                        this.data.bubbleScale
                    );
Chart.default
                    const colors = [];
                    if (this.renderer.plugin.settings.themeable) {
                        let i = 1;
                        while (true) {
                            let color = getComputedStyle(this.el).getPropertyValue(`--chart-color-${i}`);
                            if (color) {
                                colors.push(color);
                                i++;
                            } else {
                                break;
                            }
                        }
                    }

                    x.labels = csvData.labels;
                    x.datasets = [];

                    const defaultColors = colors.length ? colors : this.renderer.plugin.settings.colors;

                    for (let i = 0; csvData.dataFields.length > i; i++) {
                        const dataset: any = {
                            label: csvData.dataFields[i].dataTitle ?? "",
                            data: csvData.dataFields[i].data,
                            backgroundColor: this.data.labelColors ? colors.length ? generateInnerColors(colors, this.data.transparency) : generateInnerColors(this.renderer.plugin.settings.colors, this.data.transparency) : colors.length ? generateInnerColors(colors, this.data.transparency)[i] : generateInnerColors(this.renderer.plugin.settings.colors, this.data.transparency)[i],
                            borderColor: this.data.labelColors ? colors.length ? colors : this.renderer.plugin.settings.colors : colors.length ? colors[i] : this.renderer.plugin.settings.colors[i],
                            borderWidth: 1,
                            fill: this.data.fill ? this.data.stacked ? i == 0 ? 'origin' : '-1' : true : false,
                            tension: this.data.tension ?? 0,
                        };

                        if (this.data.type === 'sankey') {
                            const csvColorFrom = (csvData.dataFields[i] as any).colorFrom;
                            const csvColorTo = (csvData.dataFields[i] as any).colorTo;
                            
                            const nodeColorMap = new Map<string, string>();
                            let colorIndex = 0;
                            
                            if (Array.isArray(dataset.data)) {
                                dataset.data.forEach((item: any) => {
                                    if (Array.isArray(item) && item.length === 3) {
                                        const from = item[0];
                                        const to = item[2];
                                        
                                        if (!nodeColorMap.has(from)) {
                                            nodeColorMap.set(from, defaultColors[colorIndex % defaultColors.length]);
                                            colorIndex++;
                                        }
                                        if (!nodeColorMap.has(to)) {
                                            nodeColorMap.set(to, defaultColors[colorIndex % defaultColors.length]);
                                            colorIndex++;
                                        }
                                    }
                                });
                            }
                            
                            dataset.colorFrom = (c: any) => {
                                const from = c.dataset.data[c.dataIndex].from;
                                return csvColorFrom?.[from] 
                                    || nodeColorMap.get(from) 
                                    || defaultColors[c.dataIndex % defaultColors.length];
                            };
                            
                            dataset.colorTo = (c: any) => {
                                const to = c.dataset.data[c.dataIndex].to;
                                return csvColorTo?.[to] 
                                    || nodeColorMap.get(to) 
                                    || defaultColors[c.dataIndex % defaultColors.length];
                            };
                        }

                        x.datasets.push(dataset);
                    }

                    if (this.data.type === 'sankey') {
                        x.datasets = x.datasets.map((dataset: any) => {
                            return {
                                ...dataset,
                                data: dataset.data.map((item: any) => 
                                    Array.isArray(item) && item.length === 3 ?
                                    {
                                        from: item[0],
                                        flow: item[1],
                                        to: item[2],
                                    } : item
                                )
                            };
                        });
                    }

                    data.chartOptions.data.labels = x.labels;
                    data.chartOptions.data.datasets = x.datasets;
                    
                    this.fileRef = await this.findFileForWatch();

                } catch (error) {
                    throw new Error(`CSV Error: ${error.message}`);
                }
            }
            else if (this.mode === 'table') {
                const colors = [];
                if (this.renderer.plugin.settings.themeable) {
                    let i = 1;
                    while (true) {
                        let color = getComputedStyle(this.el).getPropertyValue(`--chart-color-${i}`);
                        if (color) {
                            colors.push(color);
                            i++;
                        } else {
                            break;
                        }
                    }
                }
                x.datasets = [];
                
                let linkDest: TFile;
                if (this.data.file) {
                    linkDest = this.renderer.plugin.app.metadataCache.getFirstLinkpathDest(
                        this.data.file, 
                        this.renderer.plugin.app.workspace.getActiveFile()?.path || this.ownPath
                    );
                }
                
                const targetFile = linkDest ?? this.renderer.plugin.app.vault.getAbstractFileByPath(this.ownPath) as TFile;
                
                if (!targetFile) {
                    throw new Error("Cannot find source file for table data");
                }
                
                let fileCache = this.renderer.plugin.app.metadataCache.getFileCache(targetFile);
                
                if (!fileCache || !fileCache.sections) {
                    await new Promise(resolve => setTimeout(resolve, 100));
                    fileCache = this.renderer.plugin.app.metadataCache.getFileCache(targetFile);
                }
                
                if (!fileCache) {
                    throw new Error("File metadata not ready");
                }
                
                if (!fileCache.sections) {
                    throw new Error("File sections not indexed yet");
                }
                
                const pos = fileCache.sections.find(pre => pre.id === this.data.id)?.position;
                
                if (!pos) {
                    throw new Error(`Block ID "${this.data.id}" not found`);
                }

                const tableString = (await this.renderer.plugin.app.vault.cachedRead(targetFile)).substring(pos.start.offset, pos.end.offset);
                
                // Cache table content untuk comparison nanti
                this._cachedTableContent = tableString;
                
                let tableData;
                try {
                    tableData = generateTableData(
                        tableString, 
                        this.data.layout ?? 'columns', 
                        this.data.select, 
                        this.data.type,
                        this.data.bubbleScale
                    );
                } catch (error) {
                    throw new Error(`Failed to parse table: ${error.message}`);
                }
                x.labels = tableData.labels;
                for (let i = 0; tableData.dataFields.length > i; i++) {
                    x.datasets.push({
                        label: tableData.dataFields[i].dataTitle ?? "",
                        data: tableData.dataFields[i].data,
                        backgroundColor: this.data.labelColors ? colors.length ? generateInnerColors(colors, this.data.transparency) : generateInnerColors(this.renderer.plugin.settings.colors, this.data.transparency) : colors.length ? generateInnerColors(colors, this.data.transparency)[i] : generateInnerColors(this.renderer.plugin.settings.colors, this.data.transparency)[i],
                        borderColor: this.data.labelColors ? colors.length ? colors : this.renderer.plugin.settings.colors : colors.length ? colors[i] : this.renderer.plugin.settings.colors[i],
                        borderWidth: 1,
                        fill: this.data.fill ? this.data.stacked ? i == 0 ? 'origin' : '-1' : true : false,
                        tension: this.data.tension ?? 0,
                    });
                }
                data.chartOptions.data.labels = x.labels;
                data.chartOptions.data.datasets = x.datasets;
            }
            
            this.chart = this.renderer.renderRaw(data, this.containerEl);

            if (this._isUnloaded) {
                this.chart?.destroy();
                return;
            }

        } catch (error) {
            renderError(error, this.el);
        }
        
        if (this.mode === 'csv' || this.mode === 'table') {
            this.renderer.plugin.app.vault.on("modify", this.changeHandler);
        }
        this.renderer.plugin.app.workspace.on('css-change', this.reload);
        
        // Update color hanya saat benar-benar perlu dengan debouncing lebih lama
        this.registerEvent(
            this.renderer.plugin.app.workspace.on('active-leaf-change', (leaf) => {
                if (!leaf || !this.chart || this._isUnloaded) return;
                
                // Clear timeout sebelumnya
                if (this._updateColorTimeout) {
                    clearTimeout(this._updateColorTimeout);
                }
                
                // Debounce untuk menghindari update berlebihan
                this._updateColorTimeout = setTimeout(() => {
                    if (this._isUnloaded) return;

                    if (this.chart && this.containerEl.isConnected) {
                        this.updateChartColors();
                    }
                    this._updateColorTimeout = null;
                }, 300);
            })
        );
    }

    updateChartColors() {
        if (!this.chart || !this.chart.canvas || this._isUnloaded) return;
        
        const textColor = getComputedStyle(this.el).getPropertyValue('--text-muted') 
            || getComputedStyle(this.el).getPropertyValue('--text-normal') 
            || '#888888';
        const gridColor = getComputedStyle(this.el).getPropertyValue('--background-modifier-border') 
            || 'rgba(128, 128, 128, 0.2)';
        
        // Cek apakah warna benar-benar berubah
        let needsUpdate = false;
        
        if (this.chart.options.scales?.['x']?.grid?.color !== gridColor) {
            this.chart.options.scales['x'].grid && (this.chart.options.scales['x'].grid.color = gridColor);
            needsUpdate = true;
        }
        if (this.chart.options.scales?.['y']?.grid?.color !== gridColor) {
            this.chart.options.scales['y'].grid && (this.chart.options.scales['y'].grid.color = gridColor);
            needsUpdate = true;
        }
        if (this.chart.options.scales?.['r']?.grid?.color !== gridColor) {
            this.chart.options.scales['r'].grid && (this.chart.options.scales['r'].grid.color = gridColor);
            needsUpdate = true;
        }
        
        if (Chart.defaults.color !== textColor) {
            Chart.defaults.color = textColor;
            needsUpdate = true;
        }
        
        // Hanya update jika benar-benar ada perubahan
        if (needsUpdate) {
            this.chart.update('none');
        }
    }

    changeHandler(file: TFile) {
        if (this._isUnloaded) return;

        if (this.mode === 'csv' && this.fileRef) {
            if (file.path === this.fileRef.path) {
                this.reload();
            }
        }
        else if (this.mode === 'table') {
            const shouldReload = this.data.file ? 
                file.basename === this.data.file || file.path.endsWith(this.data.file) 
                : file.path === this.ownPath;
            
            if (shouldReload) {
				// Cek apakah table block benar-benar berubah
                this.checkAndReloadIfTableChanged(file);
            }
        }
    }

    async checkAndReloadIfTableChanged(file: TFile) {
        if (this._isUnloaded) return;

        try {
            const fileCache = this.renderer.plugin.app.metadataCache.getFileCache(file);
            if (!fileCache?.sections) return;
            
            const pos = fileCache.sections.find(pre => pre.id === this.data.id)?.position;
            if (!pos) return;
            
            const tableString = (await this.renderer.plugin.app.vault.cachedRead(file))
                .substring(pos.start.offset, pos.end.offset);
            
            // Hanya reload jika table content benar-benar berubah
            if (this._cachedTableContent !== tableString) {
                this._cachedTableContent = tableString;
                
                // Clear timeout sebelumnya jika ada
                if (this._reloadTimeout) {
                    clearTimeout(this._reloadTimeout);
                }
                
                // Debounce reload - tunggu user selesai mengetik
                this._reloadTimeout = setTimeout(() => {
                    if (this._isUnloaded) return;

                    const now = Date.now();
                    // Hanya reload jika sudah 500ms sejak reload terakhir
                    if (now - this._lastReloadTime > 500) {
                        this._lastReloadTime = now;
                        this.reload();
                    }
                    this._reloadTimeout = null;
                }, 300); // Tunggu 300ms setelah perubahan terakhir
            }
        } catch (error) {
            if (!this._isUnloaded) {
                console.error('Error checking table changes:', error);
        
            }
        }
    }

    async reload() {
        if (this._isUnloaded) return;

        if (this.mode === 'csv' && this.chart) {
            try {
                const { parseCSVFile } = await import('src/csvParser');
                const csvData = await parseCSVFile(
                    this.renderer.plugin.app,
                    this.data.file,
                    this.data.layout ?? 'columns',
                    this.data.select,
                    this.ownPath,
                    this.data.type,
                    this.data.bubbleScale
                );

                const newStructure = JSON.stringify({
                    labelsCount: csvData.labels.length,
                    seriesCount: csvData.dataFields.length,
                    seriesNames: csvData.dataFields.map(f => f.dataTitle)
                });

                if (this._lastDataStructure === newStructure) {
                    this.chart.data.labels = csvData.labels;
                
                    csvData.dataFields.forEach((field, i) => {
                        if (this.chart.data.datasets[i]) {
                            this.chart.data.datasets[i].data = field.data;
                            this.chart.data.datasets[i].label = field.dataTitle;
                        }
                    });

                    this.chart.update('none');
                    return;
                } else {
                    this._lastDataStructure = newStructure;
                }
            } catch (error) {
                console.error('Fast reload failed, falling back to full reload:', error);
            }
        }

        // Try fast update for table mode
        if (this.mode === 'table' && this.chart) {
            try {
                // Get table data
                let linkDest: TFile;
                if (this.data.file) {
                    linkDest = this.renderer.plugin.app.metadataCache.getFirstLinkpathDest(
                        this.data.file,
                        this.renderer.plugin.app.workspace.getActiveFile()?.path || this.ownPath
                    );
                }
                
                const targetFile = linkDest ?? this.renderer.plugin.app.vault.getAbstractFileByPath(this.ownPath) as TFile;
                
                if (!targetFile) {
                    throw new Error("Cannot find source file");
                }
                
                const fileCache = this.renderer.plugin.app.metadataCache.getFileCache(targetFile);
                if (!fileCache?.sections) {
                    throw new Error("File sections not ready");
                }
                
                const pos = fileCache.sections.find(pre => pre.id === this.data.id)?.position;
                if (!pos) {
                    throw new Error(`Block ID "${this.data.id}" not found`);
                }

                const tableString = (await this.renderer.plugin.app.vault.cachedRead(targetFile))
                    .substring(pos.start.offset, pos.end.offset);
                
                const { generateTableData } = await import('src/chartFromTable');
                const tableData = generateTableData(
                    tableString,
                    this.data.layout ?? 'columns',
                    this.data.select,
                    this.data.type,
                    this.data.bubbleScale
                );

                // Check structure
                const newStructure = JSON.stringify({
                    labelsCount: tableData.labels.length,
                    seriesCount: tableData.dataFields.length,
                    seriesNames: tableData.dataFields.map(f => f.dataTitle)
                });

                if (this._lastDataStructure === newStructure) {
                    // ✅ FAST PATH
                    this.chart.data.labels = tableData.labels;
                    
                    tableData.dataFields.forEach((field, i) => {
                        if (this.chart.data.datasets[i]) {
                            this.chart.data.datasets[i].data = field.data;
                            this.chart.data.datasets[i].label = field.dataTitle;
                        }
                    });

                    this.chart.update('none');
                    return;  // EXIT
                } else {
                    this._lastDataStructure = newStructure;
                }
                
            } catch (error) {
                console.error('Fast reload failed, falling back to full reload:', error);
            }
        }
        
        console.log('Chart structure changed, performing full reload');
        
        const scrollY = window.scrollY;
        const scrollX = window.scrollX;
        
        this.onunload();

        if (this._isUnloaded) return;
        
        await this.onload();
        
        // Restore dengan multiple fallback menggunakan requestAnimationFrame
        requestAnimationFrame(() => {
            if (this._isUnloaded) return; 

            // Pertama restore scroll
            window.scrollTo(scrollX, scrollY);
            
        });
    }

    onunload() {
        this._isUnloaded = true;

        // Clear semua timeout
        if (this._updateColorTimeout) {
            clearTimeout(this._updateColorTimeout);
            this._updateColorTimeout = null;
        }
        if (this._reloadTimeout) {
            clearTimeout(this._reloadTimeout);
            this._reloadTimeout = null;
        }
        
        this.renderer.plugin.app.vault.off("modify", this.changeHandler);
        this.renderer.plugin.app.workspace.off('css-change', this.reload);
        
        this.el.empty();

        if (this.chart) {
            this.chart.destroy();
            this.chart = null;
        }
        
        // Clear cache
        this.fileRef = null;
        this._cachedTableContent = null;
    }
}