import { App, Notice, TFile } from 'obsidian';
import Papa from 'papaparse';
import type { DataField, BubbleScaleType } from 'src/constants/settingsConstants';
import { getBubbleScaleRange } from 'src/constants/settingsConstants';
import { createChartError } from 'src/util';

export interface CSVData {
    labels: string[];
    dataFields: DataField[];
}

export async function findCSVFile(app: App, filename: string, sourcePath: string): Promise<TFile | null> {
    let file = app.vault.getAbstractFileByPath(filename);
    if (file instanceof TFile) {
        return file;
    }

    const currentFile = app.workspace.getActiveFile();
    if (currentFile) {
        file = app.metadataCache.getFirstLinkpathDest(filename, currentFile.path);
        if (file instanceof TFile) {
            return file;
        }
    }

    if (sourcePath) {
        file = app.metadataCache.getFirstLinkpathDest(filename, sourcePath);
        if (file instanceof TFile) {
            return file;
        }
    }

    const allFiles = app.vault.getFiles();
    const matchingFiles = allFiles.filter(f => f.name === filename || f.path.endsWith(filename));
    
    if (matchingFiles.length === 1) {
        return matchingFiles[0];
    } else if (matchingFiles.length > 1) {
        const attachmentFile = matchingFiles.find(f => f.path.includes('attachment'));
        if (attachmentFile) return attachmentFile;
        return matchingFiles[0];
    }

    return null;
}

export async function parseCSVFile(
    app: App,
    file: string,
    layout: 'columns' | 'rows' = 'columns',
    selected?: string[],
    sourcePath?: string,
    chartType?: string,
    bubbleScale?: BubbleScaleType
): Promise<CSVData> {
    try {
        const csvFile = await findCSVFile(app, file, sourcePath);
        
        if (!csvFile) {
            throw createChartError(
                'file',
                `CSV file not found: ${file}`,
                undefined,
                [
                    `Check if the file exists in your vault`,
                    `Try using the full path: folder/file.csv`,
                    `Ensure the file has .csv extension`
                ]
            );
        }

        const content = await app.vault.read(csvFile);
        
        const parseResult = Papa.parse(content, {
            header: true,
            dynamicTyping: true,
            skipEmptyLines: true,
            trimHeaders: true,
            delimitersToGuess: [',', '\t', '|', ';']
        });

        if (parseResult.errors.length > 0) {
            console.error('CSV Parse Errors:', parseResult.errors);
            throw new Error(`CSV parsing error: ${parseResult.errors[0].message}`);
        }

        const data = parseResult.data;
        
        if (!data || data.length === 0) {
            throw new Error('CSV file is empty');
        }

        if (chartType === 'sankey') {
            return generateSankeyData(data, selected);
        }

        if (chartType === 'scatter' || chartType === 'bubble') {
            return generateScatterData(data, selected, chartType === 'bubble', bubbleScale);
        }

        return generateCSVData(data, layout, selected, chartType);
    } catch (error) {
        throw error;
    }
}

function generateCSVData(
    parsedData: any[],
    layout: 'columns' | 'rows',
    selected?: string[],
    chartType?: string
): CSVData {
    if (layout === 'columns') {
        return generateFromColumns(parsedData, selected, chartType);
    } else {
        return generateFromRows(parsedData, selected, chartType);
    }
}

/**
 * Generate data from column-oriented CSV
 * Now uses Assignment Mode for all chart types (except scatter/bubble/sankey)
 */
function generateFromColumns(data: any[], selected?: string[], chartType?: string): CSVData {
    const headers = Object.keys(data[0]);
    
    if (headers.length === 0) {
        throw new Error('No columns found in CSV');
    }

    // Assignment mode: [label_column, data_column1, data_column2, ...]
    if (selected && selected.length >= 2) {
        const labelColumn = selected[0];
        const dataColumns = selected.slice(1);
        
        if (!headers.includes(labelColumn)) {
            throw new Error(`Label column "${labelColumn}" not found. Available: ${headers.join(', ')}`);
        }
        
        for (const col of dataColumns) {
            if (!headers.includes(col)) {
                throw new Error(`Data column "${col}" not found. Available: ${headers.join(', ')}`);
            }
        }
        
        const labels = data.map(row => String(row[labelColumn] ?? ''));
        const dataFields: DataField[] = dataColumns.map(col => ({
            dataTitle: col,
            data: data.map(row => row[col] ?? 0)
        }));
        
        return { labels, dataFields };
    }
    
    // Default behavior (no select): first column = labels, rest = data
    const labelColumn = headers[0];
    const labels = data.map(row => String(row[labelColumn] ?? ''));

    const dataColumns = headers.slice(1);
    const dataFields: DataField[] = dataColumns.map(col => ({
        dataTitle: col,
        data: data.map(row => row[col] ?? 0)
    }));

    return { labels, dataFields };
}

/**
 * Generate data from row-oriented CSV
 * Now uses Assignment Mode for all chart types (except scatter/bubble/sankey)
 * Supports transpose mode for standard charts
 */
function generateFromRows(data: any[], selected?: string[], chartType?: string): CSVData {
    const headers = Object.keys(data[0]);
    
    if (headers.length === 0) {
        throw new Error('No columns found in CSV');
    }

    const nameColumn = headers[0];
    const labels = headers.slice(1);

    // Check if this is transpose mode
    if (selected && selected.length >= 2 && isTransposeMode(data, selected)) {
        const identifierColumn = selected[0];
        const targetValues = selected.slice(1);
        return transposeByIdentifierColumn(data, identifierColumn, targetValues);
    }

    // Assignment mode
    if (selected && selected.length >= 2) {
        const labelRowName = selected[0];
        const dataRowNames = selected.slice(1);
        
        const labelRow = data.find(row => String(row[nameColumn]) === labelRowName);
        if (!labelRow) {
            const availableRows = data.map(row => String(row[nameColumn])).join(', ');
            
            // ✅ FIX: Check if it's actually a column name
            const isColumnName = headers.includes(labelRowName);
            
            if (isColumnName) {
                // It's a column name - user probably wants transpose mode
                const columnValues = data.map(row => String(row[labelRowName])).join(', ');
                
                throw new Error(
                    `"${labelRowName}" is a column name, not a row identifier. ` +
                    `For rows layout with column "${labelRowName}", ` +
                    `available values are: ${columnValues}. ` +
                    `\n\nDid you mean: select: [${labelRowName}, ${columnValues.split(', ').join(', ')}]?`
                );
            }
            
            // Not a column name - show available row identifiers
            throw new Error(
                `Label row "${labelRowName}" not found. ` +
                `Available row identifiers (from column "${nameColumn}"): ${availableRows}`
            );
        }
        
        const rowLabels = labels.map(label => String(labelRow[label] ?? ''));
        
        const dataFields: DataField[] = [];
        for (const rowName of dataRowNames) {
            const dataRow = data.find(row => String(row[nameColumn]) === rowName);
            if (!dataRow) {
                const availableRows = data.map(row => String(row[nameColumn])).join(', ');
                throw new Error(
                    `Data row "${rowName}" not found. ` +
                    `Available row identifiers (from column "${nameColumn}"): ${availableRows}`
                );
            }
            dataFields.push({
                dataTitle: String(dataRow[nameColumn] ?? ''),
                data: labels.map(label => dataRow[label] ?? 0)
            });
        }
        
        return { labels: rowLabels, dataFields };
    }

    // Default behavior
    const dataFields: DataField[] = data.map(row => ({
        dataTitle: String(row[nameColumn] ?? ''),
        data: labels.map(label => row[label] ?? 0)
    }));

    return { labels, dataFields };
}

export function validateFileConfig(yaml: any): { mode: 'csv' | 'table' | 'manual'; error?: string } {
    if (!yaml.file && !yaml.id) {
        if (!yaml.labels || !yaml.series) {
            return { mode: 'manual', error: 'Manual charts require labels and series' };
        }
        return { mode: 'manual' };
    }
    
    if (yaml.id) {
        return { mode: 'table' };
    }
    
    if (yaml.file) {
        const fileName = yaml.file.toLowerCase();
        
        if (fileName.endsWith('.csv')) {
            if (!yaml.type) {
                return { mode: 'csv', error: 'Chart type is required' };
            }
            return { mode: 'csv' };
        }
        
        if (fileName.endsWith('.md')) {
            return { mode: 'table', error: 'Table charts require an "id" property' };
        }
        
        return { 
            mode: 'manual', 
            error: 'Ambiguous file reference. Add .csv extension or "id" property' 
        };
    }
    
    return { mode: 'manual' };
}

export function validateCSVConfig(yaml: any): boolean {
    const result = validateFileConfig(yaml);
    if (result.error) {
        throw new Error(result.error);
    }
    return true;
}

function generateScatterData(
    data: any[], 
    selected?: string[], 
    isBubble: boolean = false,
    bubbleScale?: BubbleScaleType
): CSVData {
    const headers = Object.keys(data[0]);
    
    if (headers.length === 0) {
        throw new Error('No columns found in CSV');
    }

    if (selected && selected.length >= 2) {
        return generateScatterFromSelect(data, headers, selected, isBubble, bubbleScale);
    }
    
    return generateScatterAutoDetect(data, headers, isBubble, bubbleScale);
}

function generateScatterAutoDetect(
    data: any[], 
    headers: string[], 
    isBubble: boolean,
    bubbleScale?: BubbleScaleType
): CSVData {
    if (isBubble) {
        if (headers.length < 3) {
            throw new Error('Bubble chart needs at least 3 columns');
        }
        
        const xCol = headers[0];
        const yCol = headers[1];
        const rCol = headers[2];
        const seriesCol = headers[3];
        
        return generateScatterFromColumns(data, xCol, yCol, rCol, seriesCol, bubbleScale);
    } else {
        if (headers.length < 2) {
            throw new Error('Scatter chart needs at least 2 columns');
        }
        
        const xCol = headers[0];
        const yCol = headers[1];
        const seriesCol = headers[2];
        
        return generateScatterFromColumns(data, xCol, yCol, null, seriesCol, bubbleScale);
    }
}

function generateScatterFromSelect(
    data: any[], 
    headers: string[], 
    selected: string[], 
    isBubble: boolean,
    bubbleScale?: BubbleScaleType
): CSVData {
    if (isBubble) {
        if (selected.length < 3) {
            throw new Error('Bubble chart needs at least 3 columns');
        }
        
        const xCol = selected[0];
        const yCol = selected[1];
        const rCol = selected[2];
        const seriesCol = selected[3];
        
        if (!headers.includes(xCol)) throw new Error(`Column "${xCol}" not found`);
        if (!headers.includes(yCol)) throw new Error(`Column "${yCol}" not found`);
        if (!headers.includes(rCol)) throw new Error(`Column "${rCol}" not found`);
        if (seriesCol && !headers.includes(seriesCol)) {
            throw new Error(`Column "${seriesCol}" not found`);
        }
        
        return generateScatterFromColumns(data, xCol, yCol, rCol, seriesCol, bubbleScale);
    } else {
        if (selected.length < 2) {
            throw new Error('Scatter chart needs at least 2 columns');
        }
        
        const xCol = selected[0];
        const yCol = selected[1];
        const seriesCol = selected[2];
        
        if (!headers.includes(xCol)) throw new Error(`Column "${xCol}" not found`);
        if (!headers.includes(yCol)) throw new Error(`Column "${yCol}" not found`);
        if (seriesCol && !headers.includes(seriesCol)) {
            throw new Error(`Column "${seriesCol}" not found`);
        }
        
        return generateScatterFromColumns(data, xCol, yCol, null, seriesCol, bubbleScale);
    }
}

function generateScatterFromColumns(
    data: any[],
    xCol: string,
    yCol: string,
    rCol: string | null,
    seriesCol?: string,
    bubbleScale?: BubbleScaleType
): CSVData {
    let rMin = Infinity;
    let rMax = -Infinity;
    
    if (rCol) {
        data.forEach(row => {
            const rVal = row[rCol];
            if (typeof rVal === 'number' && !isNaN(rVal)) {
                rMin = Math.min(rMin, rVal);
                rMax = Math.max(rMax, rVal);
            }
        });
        
        if (rMin === Infinity || rMax === -Infinity) {
            rMin = 0;
            rMax = 100;
        }
        if (rMin === rMax) {
            rMin = rMax > 0 ? 0 : -1;
        }
    }
    
    const scaleRadius = (value: number): number => {
        if (!rCol) return 10;
        
        const rawValue = typeof value === 'number' && !isNaN(value) ? value : rMin;
        
        if (rMax === rMin) {
            const range = getBubbleScaleRange(bubbleScale);
            return (range.min + range.max) / 2;
        }
        
        const range = getBubbleScaleRange(bubbleScale);
        const normalized = (rawValue - rMin) / (rMax - rMin);
        return range.min + (normalized * (range.max - range.min));
    };

    if (seriesCol) {
        const seriesMap = new Map<string, Array<any>>();
        
        data.forEach(row => {
            const seriesName = String(row[seriesCol] ?? 'Default');
            if (!seriesMap.has(seriesName)) {
                seriesMap.set(seriesName, []);
            }
            
            const point: any = {
                x: row[xCol] ?? 0,
                y: row[yCol] ?? 0
            };
            
            if (rCol) {
                const originalR = row[rCol] ?? rMin;
                point.r = scaleRadius(originalR);
                point._originalR = originalR;
            }
            
            seriesMap.get(seriesName).push(point);
        });

        const dataFields: DataField[] = Array.from(seriesMap.entries()).map(([name, points]) => ({
            dataTitle: name,
            data: points as any
        }));

        return { labels: [], dataFields };
    } else {
        const points = data.map(row => {
            const point: any = {
                x: row[xCol] ?? 0,
                y: row[yCol] ?? 0
            };
            
            if (rCol) {
                const originalR = row[rCol] ?? rMin;
                point.r = scaleRadius(originalR);
                point._originalR = originalR;
            }
            
            return point;
        });

        return {
            labels: [],
            dataFields: [{
                dataTitle: 'Data',
                data: points as any
            }]
        };
    }
}

function generateSankeyData(data: any[], selected?: string[]): CSVData {
    const headers = Object.keys(data[0]);
    
    if (headers.length === 0) {
        throw new Error('No columns found in CSV');
    }

    let fromCol: string, flowCol: string, toCol: string, colorCol: string | undefined;

    if (selected && selected.length >= 3) {
        fromCol = selected[0];
        flowCol = selected[1];
        toCol = selected[2];
        colorCol = selected[3];

        if (!headers.includes(fromCol)) throw new Error(`Column "${fromCol}" not found`);
        if (!headers.includes(flowCol)) throw new Error(`Column "${flowCol}" not found`);
        if (!headers.includes(toCol)) throw new Error(`Column "${toCol}" not found`);
        if (colorCol && !headers.includes(colorCol)) {
            throw new Error(`Column "${colorCol}" not found`);
        }
    } else {
        if (headers.length < 3) {
            throw new Error('Sankey chart needs at least 3 columns');
        }
        
        fromCol = headers[0];
        flowCol = headers[1];
        toCol = headers[2];
    }

    const sankeyData = data.map(row => {
        const from = String(row[fromCol] ?? '');
        const flow = Number(row[flowCol]) || 0;
        const to = String(row[toCol] ?? '');
        
        return [from, flow, to];
    });

    let colorFrom: Record<string, string> | undefined;
    let colorTo: Record<string, string> | undefined;

    if (colorCol) {
        colorFrom = {};
        colorTo = {};
        
        data.forEach(row => {
            const from = String(row[fromCol] ?? '');
            const to = String(row[toCol] ?? '');
            const color = String(row[colorCol] ?? '');
            
            if (color) {
                colorFrom[from] = color;
                colorTo[to] = color;
            }
        });
    }

    const dataField: any = {
        dataTitle: 'Sankey',
        data: sankeyData
    };

    if (colorFrom && Object.keys(colorFrom).length > 0) {
        dataField.colorFrom = colorFrom;
    }
    if (colorTo && Object.keys(colorTo).length > 0) {
        dataField.colorTo = colorTo;
    }

    return {
        labels: [],
        dataFields: [dataField]
    };
}

/**
 * Detect if this is a transpose scenario for rows layout
 */
function isTransposeMode(
    data: any[],
    selected: string[]
): boolean {
    if (!selected || selected.length < 2) return false;
    
    const headers = Object.keys(data[0]);
    const identifierColumn = selected[0];
    const targetValues = selected.slice(1);
    
    // Check if first selection is a column
    if (!headers.includes(identifierColumn)) return false;
    
    // Check if remaining selections are values in that column
    const columnValues = data.map(row => String(row[identifierColumn]));
    const allValuesExist = targetValues.every(val => columnValues.includes(val));
    
    return allValuesExist;
}

/**
 * Transpose CSV based on identifier column and target values
 */
function transposeByIdentifierColumn(
    data: any[],
    identifierColumn: string,
    targetValues: string[]
): CSVData {
    
    const headers = Object.keys(data[0]);
    const labels = headers.filter(h => h !== identifierColumn);
    
    // Validate
    const availableValues = data.map(row => String(row[identifierColumn]));
    const missingValues = targetValues.filter(val => !availableValues.includes(val));
    
    if (missingValues.length > 0) {
        throw createChartError(
            'validation',
            `Values not found in column "${identifierColumn}"`,
            `Missing: ${missingValues.join(', ')}`,
            [
                `Available values: ${availableValues.join(', ')}`,
                `Check your select configuration in the chart block`
            ]
        );
    }
    
    const dataFields: DataField[] = targetValues.map(targetValue => {
        const row = data.find(r => String(r[identifierColumn]) === targetValue);
        
        if (!row) {
            console.warn(`Row for "${targetValue}" not found, skipping`);
            return null;
        }
        
        return {
            dataTitle: targetValue,
            data: labels.map(label => row[label] ?? 0)
        };
    }).filter(field => field !== null) as DataField[];
    
    if (dataFields.length === 0) {
        throw createChartError(
            'validation',
            'No valid data series found',
            undefined,
            [`Check if the selected values exist in column "${identifierColumn}"`]
        );
    }
    
    return { labels, dataFields };
}