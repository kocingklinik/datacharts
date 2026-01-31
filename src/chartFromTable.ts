import { Editor, Notice } from 'obsidian';
import type { DataField, BubbleScaleType } from 'src/constants/settingsConstants';
import { getBubbleScaleRange } from 'src/constants/settingsConstants';
import { createChartError } from 'src/util';

export async function chartFromTable(editor: Editor, layout: 'columns' | 'rows') {
    const {labels, dataFields} = generateTableData(editor.getSelection(), layout);
    const chart = `\`\`\`chart
type: bar
labels: [${labels}]
series:
${dataFields
    .map((data) => `  - title: ${data.dataTitle}\n    data: [${data.data}]`)
    .join("\n")}
width: 80%
beginAtZero: true
\`\`\``;

    editor.replaceSelection(chart);
}

/**
 * Parse markdown table manually to preserve all rows and maintain order
 * Returns array of row objects with column headers as keys
 */
function parseTableManually(tableString: string): Array<Record<string, string>> {
    const lines = tableString.trim().split('\n').filter(line => line.trim());
    
    if (lines.length < 2) {
        throw new Error('Table must have at least header and separator rows');
    }
    
    // Parse header row
    const headerCells = lines[0]
        .split('|')
        .map(cell => cell.trim())
        .filter(cell => cell.length > 0);
    
    if (headerCells.length === 0) {
        throw new Error('No columns found in table header');
    }
    
    // Skip separator row (line 1)
    const dataRows: Array<Record<string, string>> = [];
    
    // Parse data rows (from line 2 onwards)
    for (let i = 2; i < lines.length; i++) {
        const cells = lines[i]
            .split('|')
            .map(cell => cell.trim())
            .filter(cell => cell.length > 0);
        
        if (cells.length === 0) continue;
        
        // Create row object
        const row: Record<string, string> = {};
        headerCells.forEach((header, idx) => {
            row[header] = cells[idx] || '';
        });
        
        dataRows.push(row);
    }
    
    return dataRows;
}

/**
 * Main function to generate table data for charts
 * Supports both columns and rows layout with complete manual parsing
 */
export function generateTableData(
    table: string, 
    layout: 'columns' | 'rows', 
    selected?: string[], 
    chartType?: string,
    bubbleScale?: BubbleScaleType
) {
    try {
        const rows = parseTableManually(table);
        
        if (layout === 'columns') {
            return generateFromColumnsLayout(rows, selected, chartType, bubbleScale);
        } else {
            return generateFromRowsLayout(rows, selected, chartType, bubbleScale);
        }
    } catch (error) {
        throw error;
    }
}

/**
 * Generate chart data from COLUMNS layout
 * Table structure: Each column is a data series, first row are labels
 * 
 * Example:
 * | Category | Sales | Revenue |
 * | A        | 10    | 100     |
 * | B        | 20    | 200     |
 */
function generateFromColumnsLayout(
    rows: Array<Record<string, string>>,
    selected?: string[],
    chartType?: string,
    bubbleScale?: BubbleScaleType
): { labels: string[], dataFields: DataField[] } {
    
    if (rows.length === 0) {
        throw new Error('No data rows found in table');
    }
    
    const headers = Object.keys(rows[0]);
    
    if (headers.length === 0) {
        throw new Error('No columns found in table');
    }
    
    // Scatter/Bubble charts need special handling
    if (chartType === 'scatter' || chartType === 'bubble') {
        return generateScatterBubbleFromColumns(rows, selected, chartType === 'bubble', bubbleScale);
    }
    
    // Standard chart types (bar, line, pie, doughnut, radar, polarArea)
    return generateStandardChartFromColumns(rows, selected);
}

/**
 * Generate chart data from ROWS layout
 * Supports special "transpose mode" when select references column values
 */
function generateFromRowsLayout(
    rows: Array<Record<string, string>>,
    selected?: string[],
    chartType?: string,
    bubbleScale?: BubbleScaleType
): { labels: string[], dataFields: DataField[] } {
    
    if (rows.length === 0) {
        throw new Error('No data rows found in table');
    }
    
    const headers = Object.keys(rows[0]);
    
    if (headers.length === 0) {
        throw new Error('No columns found in table');
    }
    
    // Scatter/Bubble charts need special handling (no transpose mode)
    if (chartType === 'scatter' || chartType === 'bubble') {
        return generateScatterBubbleFromRows(rows, selected, chartType === 'bubble', bubbleScale);
    }
    
    // Check if this is transpose mode for standard charts
    if (selected && selected.length >= 2 && isTransposeMode(rows, selected)) {
        const identifierColumn = selected[0];
        const targetValues = selected.slice(1);
        return transposeByIdentifierColumn(rows, identifierColumn, targetValues);
    }
    
    // Standard rows layout
    return generateStandardChartFromRows(rows, selected);
}

/**
 * Detect if this is a transpose scenario for rows layout
 * Returns true if first selected item is a column name that contains the rest as values
 */
function isTransposeMode(
    rows: Array<Record<string, string>>,
    selected: string[]
): boolean {
    if (!selected || selected.length < 2) return false;
    
    const headers = Object.keys(rows[0]);
    const identifierColumn = selected[0];
    const targetValues = selected.slice(1);
    
    // Check if first selection is a column
    if (!headers.includes(identifierColumn)) return false;
    
    // Check if remaining selections are values in that column
    const columnValues = rows.map(row => String(row[identifierColumn]));
    const allValuesExist = targetValues.every(val => columnValues.includes(val));
    
    return allValuesExist;
}

/**
 * Transpose table based on identifier column and target values
 * Converts column headers to labels and selected values to series
 */
function transposeByIdentifierColumn(
    rows: Array<Record<string, string>>,
    identifierColumn: string,
    targetValues: string[]
): { labels: string[], dataFields: DataField[] } {
    
    const headers = Object.keys(rows[0]);
    const labels = headers.filter(h => h !== identifierColumn);
    
    // Get all available values in identifier column
    const availableValues = rows.map(row => String(row[identifierColumn]));
    
    // Validate that all target values exist
    const missingValues = targetValues.filter(val => !availableValues.includes(val));
    
    if (missingValues.length > 0) {
        throw createChartError(
            'validation',
            `Values not found in column "${identifierColumn}"`,
            `Missing: ${missingValues.join(', ')}`,
            [
                `Available values: ${availableValues.join(', ')}`,
                `Check your select configuration`,
                `Values are case-sensitive`
            ]
        );
    }
    
    // Filter and build data
    const dataFields: DataField[] = targetValues.map(targetValue => {
        const row = rows.find(r => String(r[identifierColumn]) === targetValue);
        
        if (!row) {
            // This shouldn't happen after validation above, but keep for safety
            console.warn(`Row for "${targetValue}" not found, skipping`);
            return null;
        }
        
        return {
            dataTitle: targetValue,
            data: labels.map(label => {
                const val = row[label];
                const num = Number(val);
                return isNaN(num) ? val : num;
            })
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

/**
 * Generate standard chart data from columns layout
 * Assignment mode: [label_col, data_col1, data_col2, ...]
 */
function generateStandardChartFromColumns(
    rows: Array<Record<string, string>>,
    selected?: string[]
): { labels: string[], dataFields: DataField[] } {
    
    const headers = Object.keys(rows[0]);
    
    // Assignment mode with selection
    if (selected && selected.length >= 2) {
        const labelColumn = selected[0];
        const dataColumns = selected.slice(1);
        
        // Validate columns exist
        if (!headers.includes(labelColumn)) {
            throw createChartError(
                'validation',
                `Column "${labelColumn}" not found`,
                `Available columns: ${headers.join(', ')}`,
                [
                    `Check your select configuration`,
                    `Column names are case-sensitive`
                ]
            );
        }
        
        for (const col of dataColumns) {
            if (!headers.includes(col)) {
                throw new Error(`Data column "${col}" not found. Available: ${headers.join(', ')}`);
            }
        }
        
        // Extract data with preserved order
        const labels = rows.map(row => String(row[labelColumn] ?? ''));
        const dataFields: DataField[] = dataColumns.map(col => ({
            dataTitle: col,
            data: rows.map(row => {
                const val = row[col];
                const num = Number(val);
                return isNaN(num) ? val : num;
            })
        }));
        
        return { labels, dataFields };
    }
    
    // Default: first column = labels, rest = data
    const labelColumn = headers[0];
    const labels = rows.map(row => String(row[labelColumn] ?? ''));
    
    const dataColumns = headers.slice(1);
    const dataFields: DataField[] = dataColumns.map(col => ({
        dataTitle: col,
        data: rows.map(row => {
            const val = row[col];
            const num = Number(val);
            return isNaN(num) ? val : num;
        })
    }));
    
    return { labels, dataFields };
}

/**
 * Generate standard chart data from rows layout
 * Assignment mode: [label_row_identifier, data_row1_identifier, data_row2_identifier, ...]
 */
function generateStandardChartFromRows(
    rows: Array<Record<string, string>>,
    selected?: string[]
): { labels: string[], dataFields: DataField[] } {
    
    const headers = Object.keys(rows[0]);
    const firstColumn = headers[0];
    const dataColumns = headers.slice(1);
    
    if (selected && selected.length >= 2) {
        const labelRowIdentifier = selected[0];
        const dataRowIdentifiers = selected.slice(1);
        
        const labelRow = rows.find(row => String(row[firstColumn]) === labelRowIdentifier);
        if (!labelRow) {
            const availableRows = rows.map(row => String(row[firstColumn])).join(', ');
            
            // ✅ FIX: Check if it's a column name
            const isColumnName = headers.includes(labelRowIdentifier);
            
            if (isColumnName) {
                const columnValues = rows.map(row => String(row[labelRowIdentifier])).join(', ');
                
                throw new Error(
                    `"${labelRowIdentifier}" is a column name, not a row identifier. ` +
                    `For rows layout with column "${labelRowIdentifier}", ` +
                    `available values are: ${columnValues}. ` +
                    `\n\nDid you mean: select: [${labelRowIdentifier}, ${columnValues.split(', ').join(', ')}]?`
                );
            }
            
            throw new Error(
                `Label row "${labelRowIdentifier}" not found. ` +
                `Available row identifiers (from column "${firstColumn}"): ${availableRows}`
            );
        }
        
        // Extract labels from the label row
        const labels = dataColumns.map(col => String(labelRow[col] ?? ''));
        
        // Extract data from selected rows
        const dataFields: DataField[] = [];
        for (const rowIdentifier of dataRowIdentifiers) {
            const dataRow = rows.find(row => String(row[firstColumn]) === rowIdentifier);
            if (!dataRow) {
                const availableRows = rows.map(row => String(row[firstColumn])).join(', ');
                throw new Error(
                    `Data row "${rowIdentifier}" not found. ` +
                    `Available row identifiers (from column "${firstColumn}"): ${availableRows}`
                );
            }
            
            dataFields.push({
                dataTitle: String(dataRow[firstColumn] ?? ''),
                data: dataColumns.map(col => {
                    const val = dataRow[col];
                    const num = Number(val);
                    return isNaN(num) ? val : num;
                })
            });
        }
        
        return { labels, dataFields };
    }
    
    // Default behavior
    const labels = dataColumns;
    
    const dataFields: DataField[] = rows.map(row => ({
        dataTitle: String(row[firstColumn] ?? ''),
        data: dataColumns.map(col => {
            const val = row[col];
            const num = Number(val);
            return isNaN(num) ? val : num;
        })
    }));
    
    return { labels, dataFields };
}

/**
 * Generate scatter/bubble data from columns layout
 * For Scatter: [x_col, y_col, series_col (optional)]
 * For Bubble: [x_col, y_col, r_col, series_col (optional)]
 */
function generateScatterBubbleFromColumns(
    rows: Array<Record<string, string>>,
    selected?: string[],
    isBubble: boolean = false,
    bubbleScale?: BubbleScaleType
): { labels: string[], dataFields: DataField[] } {
    
    const headers = Object.keys(rows[0]);
    
    let xCol: string, yCol: string, rCol: string | null = null, seriesCol: string | undefined;
    
    // Determine which columns to use
    if (selected && selected.length >= 2) {
        // Manual selection mode
        if (isBubble && selected.length < 3) {
            throw new Error('Bubble chart select needs at least 3 columns: [x, y, r] or [x, y, r, series]');
        }
        
        xCol = selected[0];
        yCol = selected[1];
        rCol = isBubble ? selected[2] : null;
        seriesCol = isBubble ? selected[3] : selected[2];
        
        // Validate columns exist
        if (!headers.includes(xCol)) {
            throw new Error(`Column "${xCol}" not found. Available: ${headers.join(', ')}`);
        }
        if (!headers.includes(yCol)) {
            throw new Error(`Column "${yCol}" not found. Available: ${headers.join(', ')}`);
        }
        if (rCol && !headers.includes(rCol)) {
            throw new Error(`Column "${rCol}" not found. Available: ${headers.join(', ')}`);
        }
        if (seriesCol && !headers.includes(seriesCol)) {
            throw new Error(`Column "${seriesCol}" not found. Available: ${headers.join(', ')}`);
        }
        
    } else {
        // Auto-detect mode
        if (isBubble) {
            if (headers.length < 3) {
                throw new Error('Bubble chart needs at least 3 columns: X, Y, R');
            }
            xCol = headers[0];
            yCol = headers[1];
            rCol = headers[2];
            seriesCol = headers[3];
        } else {
            if (headers.length < 2) {
                throw new Error('Scatter chart needs at least 2 columns: X, Y');
            }
            xCol = headers[0];
            yCol = headers[1];
            seriesCol = headers[2];
        }
    }
    
    // Extract data arrays from all rows
    const xData: any[] = [];
    const yData: any[] = [];
    const rData: any[] = [];
    const seriesData: any[] = [];
    
    rows.forEach((row, idx) => {
        const xVal = row[xCol];
        const yVal = row[yCol];
        
        // Convert to number
        const xNum = Number(xVal);
        const yNum = Number(yVal);
        
        if (isNaN(xNum) || isNaN(yNum)) {
            console.warn(`Skipping row ${idx + 1}: invalid x or y value (x=${xVal}, y=${yVal})`);
            return;
        }
        
        xData.push(xNum);
        yData.push(yNum);
        
        if (rCol) {
            const rVal = row[rCol];
            const rNum = Number(rVal);
            if (!isNaN(rNum)) {
                rData.push(rNum);
            } else {
                console.warn(`Row ${idx + 1}: invalid r value (${rVal}), using 0`);
                rData.push(0);
            }
        }
        
        if (seriesCol) {
            seriesData.push(row[seriesCol] || 'Default');
        }
    });
    
    return buildScatterDataFields(xData, yData, rData, seriesData, isBubble, bubbleScale);
}

/**
 * Generate scatter/bubble data from rows layout
 * For Scatter: [x_row, y_row, series_row (optional)]
 * For Bubble: [x_row, y_row, r_row, series_row (optional)]
 */
function generateScatterBubbleFromRows(
    rows: Array<Record<string, string>>,
    selected?: string[],
    isBubble: boolean = false,
    bubbleScale?: BubbleScaleType
): { labels: string[], dataFields: DataField[] } {
    
    const headers = Object.keys(rows[0]);
    const firstColumn = headers[0]; // Row identifier
    const dataColumns = headers.slice(1); // Data points
    
    let xRow: string, yRow: string, rRow: string | null = null, seriesRow: string | undefined;
    
    // Determine which rows to use
    if (selected && selected.length >= 2) {
        // Manual selection mode
        if (isBubble && selected.length < 3) {
            throw new Error('Bubble chart select needs at least 3 rows: [x, y, r] or [x, y, r, series]');
        }
        
        xRow = selected[0];
        yRow = selected[1];
        rRow = isBubble ? selected[2] : null;
        seriesRow = isBubble ? selected[3] : selected[2];
        
        // Validate rows exist
        const rowIdentifiers = rows.map(row => String(row[firstColumn]));
        if (!rowIdentifiers.includes(xRow)) {
            throw new Error(`Row "${xRow}" not found. Available: ${rowIdentifiers.join(', ')}`);
        }
        if (!rowIdentifiers.includes(yRow)) {
            throw new Error(`Row "${yRow}" not found. Available: ${rowIdentifiers.join(', ')}`);
        }
        if (rRow && !rowIdentifiers.includes(rRow)) {
            throw new Error(`Row "${rRow}" not found. Available: ${rowIdentifiers.join(', ')}`);
        }
        if (seriesRow && !rowIdentifiers.includes(seriesRow)) {
            throw new Error(`Row "${seriesRow}" not found. Available: ${rowIdentifiers.join(', ')}`);
        }
        
    } else {
        // Auto-detect mode
        const rowIdentifiers = rows.map(row => String(row[firstColumn]));
        
        if (isBubble) {
            if (rows.length < 3) {
                throw new Error('Bubble chart needs at least 3 rows: X, Y, R');
            }
            xRow = rowIdentifiers[0];
            yRow = rowIdentifiers[1];
            rRow = rowIdentifiers[2];
            seriesRow = rowIdentifiers[3];
        } else {
            if (rows.length < 2) {
                throw new Error('Scatter chart needs at least 2 rows: X, Y');
            }
            xRow = rowIdentifiers[0];
            yRow = rowIdentifiers[1];
            seriesRow = rowIdentifiers[2];
        }
    }
    
    // Find the rows
    const xRowData = rows.find(row => String(row[firstColumn]) === xRow);
    const yRowData = rows.find(row => String(row[firstColumn]) === yRow);
    const rRowData = rRow ? rows.find(row => String(row[firstColumn]) === rRow) : null;
    const seriesRowData = seriesRow ? rows.find(row => String(row[firstColumn]) === seriesRow) : null;
    
    if (!xRowData || !yRowData) {
        throw new Error('Required rows not found');
    }
    
    // Extract data arrays
    const xData: any[] = [];
    const yData: any[] = [];
    const rData: any[] = [];
    const seriesData: any[] = [];
    
    dataColumns.forEach((col, idx) => {
        const xVal = Number(xRowData[col]);
        const yVal = Number(yRowData[col]);
        
        if (isNaN(xVal) || isNaN(yVal)) {
            console.warn(`Skipping column ${col}: invalid x or y value`);
            return;
        }
        
        xData.push(xVal);
        yData.push(yVal);
        
        if (rRowData) {
            const rVal = Number(rRowData[col]);
            if (!isNaN(rVal)) {
                rData.push(rVal);
            } else {
                console.warn(`Column ${col}: invalid r value, using 0`);
                rData.push(0);
            }
        }
        
        if (seriesRowData) {
            seriesData.push(seriesRowData[col] || 'Default');
        }
    });
    
    return buildScatterDataFields(xData, yData, rData, seriesData, isBubble, bubbleScale);
}

/**
 * Build final scatter/bubble data structure from extracted arrays
 * Handles radius scaling for bubble charts
 */
function buildScatterDataFields(
    xData: any[],
    yData: any[],
    rData: any[],
    seriesData: any[],
    isBubble: boolean,
    bubbleScale?: BubbleScaleType
): { labels: string[], dataFields: DataField[] } {
    
    // Calculate min/max for radius scaling if bubble chart
    let rMin = Infinity;
    let rMax = -Infinity;
    
    if (rData.length > 0) {
        rData.forEach((val: any) => {
            const rVal = Number(val);
            if (!isNaN(rVal)) {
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

    const scaleRadius = (value: any): number => {
        if (rData.length === 0) return 10;
        
        const rawValue = Number(value);
        if (isNaN(rawValue)) return 10;
        
        if (rMax === rMin) {
            const range = getBubbleScaleRange(bubbleScale);
            return (range.min + range.max) / 2;
        }
        
        const range = getBubbleScaleRange(bubbleScale);
        const normalized = (rawValue - rMin) / (rMax - rMin);
        return range.min + (normalized * (range.max - range.min));
    };

    // Group by series if series data exists
    if (seriesData.length > 0) {
        const seriesMap = new Map<string, Array<any>>();
        
        for (let i = 0; i < xData.length; i++) {
            const seriesName = String(seriesData[i] ?? 'Default');
            if (!seriesMap.has(seriesName)) {
                seriesMap.set(seriesName, []);
            }
            
            const xVal = Number(xData[i]);
            const yVal = Number(yData[i]);
            
            if (isNaN(xVal) || isNaN(yVal)) {
                console.warn(`Skipping invalid data point at index ${i}: x=${xData[i]}, y=${yData[i]}`);
                continue;
            }
            
            const point: any = { x: xVal, y: yVal };
            
            if (rData.length > 0 && isBubble) {
                const originalR = Number(rData[i]);
                if (!isNaN(originalR)) {
                    point.r = scaleRadius(originalR);
                    point._originalR = originalR;
                } else {
                    point.r = 10;
                }
            }
            
            seriesMap.get(seriesName)!.push(point);
        }

        const dataFields: DataField[] = Array.from(seriesMap.entries()).map(([name, points]) => ({
            dataTitle: name,
            data: points as any
        }));

        return { labels: [], dataFields };
    } else {
        // Single series
        const points: any[] = [];
        
        for (let i = 0; i < xData.length; i++) {
            const xVal = Number(xData[i]);
            const yVal = Number(yData[i]);
            
            if (isNaN(xVal) || isNaN(yVal)) {
                console.warn(`Skipping invalid data point at index ${i}: x=${xData[i]}, y=${yData[i]}`);
                continue;
            }
            
            const point: any = { x: xVal, y: yVal };
            
            if (rData.length > 0 && isBubble) {
                const originalR = Number(rData[i]);
                if (!isNaN(originalR)) {
                    point.r = scaleRadius(originalR);
                    point._originalR = originalR;
                } else {
                    point.r = 10;
                }
            }
            
            points.push(point);
        }

        return {
            labels: [],
            dataFields: [{
                dataTitle: isBubble ? 'Bubble Data' : 'Scatter Data',
                data: points as any
            }]
        };
    }
}