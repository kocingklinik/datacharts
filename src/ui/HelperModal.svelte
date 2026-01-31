<script lang="ts" defer>
  import { debounce, Editor, parseYaml } from "obsidian";
  import type Renderer from "../chartRenderer";
  import { createEventDispatcher } from "svelte";
  import CollapsibleSection from './CollapsibleSection.svelte'
  import { renderError } from "src/util";
  import type { DataField } from "src/constants/settingsConstants";
  import type { Chart } from "chart.js";

  export let editor: Editor;
  export let renderer: Renderer;

  const dispatch = createEventDispatcher();

  let dataSource: 'manual' | 'table' | 'csv' = 'manual';
  let chartType: string = "bar";
  let lastChart: Chart = null;
  let tension: number = 20;
  let width: number = 80;
  let fill: boolean = false;
  let labelColors: boolean = false;
  let startAtZero: boolean = false;
  let bestFit: boolean = false;
  let bestFitTitle: string;
  let bestFitNumber: string = "0";
  let labels: string = "";
  let data: DataField[] = [{ dataTitle: "", data: "" }];
  let bubbleScale: string = "medium";
  
  // File options
  let file: string = "";
  let layout: 'columns' | 'rows' = 'columns';
  let fileSelect: string = "";
  
  // Table-specific
  let tableId: string = "";
  
  let chart: string;
  let previewElement: HTMLDivElement = null;
  
  const debouncedRenderChart = debounce(
    async (yaml: any, el: HTMLElement) => {
      if(lastChart) lastChart.destroy();
      previewElement.lastElementChild?.remove();
      lastChart = renderer.renderRaw(await renderer.datasetPrep(parseYaml(yaml), el), el);
    },
    500,
    true
  );

  $: chart = dataSource === 'csv' ? 
  `type: ${chartType}
file: ${file}
layout: ${layout}${fileSelect ? `\nselect: [${fileSelect}]` : ''}${chartType === 'bubble' ? `\nbubbleScale: ${bubbleScale}` : ''}
tension: ${tension / 100}
width: ${width}%
labelColors: ${labelColors}
fill: ${fill}
beginAtZero: ${startAtZero}` 
  : dataSource === 'table' ?
  `type: ${chartType}
id: ${tableId}${file ? `\nfile: ${file}` : ''}
layout: ${layout}${fileSelect ? `\nselect: [${fileSelect}]` : ''}${chartType === 'bubble' ? `\nbubbleScale: ${bubbleScale}` : ''}
tension: ${tension / 100}
width: ${width}%
labelColors: ${labelColors}
fill: ${fill}
beginAtZero: ${startAtZero}`
  : 
  `type: ${chartType}
labels: [${labels}]
series:
${data
  .map((data) => `  - title: ${data.dataTitle}\n    data: [${data.data}]`)
  .join("\n")}${chartType === 'bubble' ? `\nbubbleScale: ${bubbleScale}` : ''}
tension: ${tension / 100}
width: ${width}%
labelColors: ${labelColors}
fill: ${fill}
beginAtZero: ${startAtZero}
bestFit: ${bestFit}
bestFitTitle: ${bestFitTitle}
bestFitNumber: ${bestFitNumber}`;

  $: {
    if (previewElement) {
      try {
        debouncedRenderChart(chart, previewElement);
      } catch (error) {
        renderError(error, previewElement);
      }
    }
  }

  function insertChart() {
    let doc = editor.getDoc();
    let cursor = doc.getCursor();
    if(lastChart) lastChart.destroy();

    doc.replaceRange("```chart\n" + chart + "\n```", cursor);
    dispatch("close");
  }
</script>

<div class="chart-modal">
  <h3>Create a new Chart</h3>
  <div class="modalColumn">
    <div>
      <table style="width:100%">
        <tr>
          <td class="desc"
            ><p class="mainDesc">Data Source</p>
            <p class="subDesc">Choose where to get chart data from</p></td
          ><td class="controlElement"
            ><select
              name="Data Source"
              class="dropdown"
              bind:value={dataSource}
            >
              <option value="manual">Manual Input</option>
              <option value="table">Table (Block ID)</option>
              <option value="csv">CSV File</option>
            </select></td
          >
        </tr>
        <tr>
          <td class="desc"
            ><p class="mainDesc">Chart Type</p>
            <p class="subDesc">Choose a Chart Type</p></td
          ><td class="controlElement"
            ><select
              name="Chart Types"
              id="chart-types"
              class="dropdown"
              bind:value={chartType}
            >
              <option value="bar">Bar</option>
              <option value="line">Line</option>
              <option value="scatter">Scatter</option>
              <option value="bubble">Bubble</option>
              <option value="pie">Pie</option>
              <option value="doughnut">Doughnut</option>
              <option value="radar">Radar</option>
              <option value="polarArea">Polar Area</option>
              <option value="sankey">Sankey</option>
            </select></td
          >
        </tr>
        {#if chartType === 'bubble'}
        <tr>
          <td class="desc"
            ><p class="mainDesc">Bubble Scale</p>
            <p class="subDesc">Control bubble size range</p></td
          ><td class="controlElement"
            ><select
              name="Bubble Scale"
              class="dropdown"
              bind:value={bubbleScale}
            >
              <option value="tiny">Tiny (2-8px)</option>
              <option value="small">Small (3-15px)</option>
              <option value="medium">Medium (5-25px)</option>
              <option value="large">Large (8-35px)</option>
              <option value="huge">Huge (10-50px)</option>
            </select></td
          >
        </tr>
        {/if}
        <tr>
          <td class="desc"
            ><p class="mainDesc">Smoothness</p>
            <p class="subDesc">Changes the smoothness of the Chart</p></td
          ><td class="controlElement"
            ><input
              type="range"
              min="0"
              max="100"
              class="slider"
              bind:value={tension}
            /></td
          >
        </tr>
        <tr>
          <td class="desc"
            ><p class="mainDesc">Width</p>
            <p class="subDesc">Changes the horizontal width</p></td
          ><td class="controlElement"
            ><input
              type="range"
              min="20"
              max="100"
              class="slider"
              bind:value={width}
            /></td
          >
        </tr>
        <tr>
          <td class="desc"
            ><p class="mainDesc">Fill</p>
            <p class="subDesc">Fill the underside of the Chart</p></td
          ><td class="controlElement"
            ><input
              type="checkbox"
              class="task-list-item-checkbox"
              style="width: 16px; height: 16px"
              bind:checked={fill}
            /></td
          >
        </tr>
        <tr>
          <td class="desc"
            ><p class="mainDesc">Distinct Colors</p>
            <p class="subDesc">Use distinct Colors for each Label</p></td
          ><td class="controlElement"
            ><input
              type="checkbox"
              class="task-list-item-checkbox"
              style="width: 16px; height: 16px"
              bind:checked={labelColors}
            /></td
          >
        </tr>
        <tr>
          <td class="desc"
            ><p class="mainDesc">Start at Zero</p>
            <p class="subDesc">Don't cut the graph at the bottom</p></td
          ><td class="controlElement"
            ><input
              type="checkbox"
              class="task-list-item-checkbox"
              style="width: 16px; height: 16px"
              bind:checked={startAtZero}
            /></td
          >
        </tr>
      </table>
      <hr />
      
      {#if dataSource === 'manual'}
        <table style="width:100%">
          {#if chartType === 'scatter' || chartType === 'bubble'}
            <tr>
              <td class="desc" colspan="2">
                <p class="mainDesc">{chartType === 'scatter' ? 'Scatter' : 'Bubble'} Data Format</p>
                <p class="subDesc">
                  Use format: <code>{chartType === 'bubble' ? '{x: 1, y: 2, r: 3}' : '{x: 1, y: 2}'}</code> separated by commas
                </p>
              </td>
            </tr>
          {:else if chartType === 'sankey'}
            <tr>
              <td class="desc" colspan="2">
                <p class="mainDesc">Sankey Data Format</p>
                <p class="subDesc">
                  Use format: <code>[from, flow, to]</code> - Example: <code>["Oil", 15, "Energy"]</code>
                </p>
              </td>
            </tr>
          {:else}
            <tr>
              <td class="desc"
                ><p class="mainDesc">X Axis</p>
                <p class="subDesc">Set Labels (Comma separated)</p></td
              >
              <td class="controlElement">
                <input
                  type="text"
                  placeholder="Monday, Tuesday, ..."
                  bind:value={labels}
                /><br />
              </td>
            </tr>
          {/if}
        </table>
        <hr />
        <table style="width:100%">
          {#each data as d, i}
            <tr>
              <td class="desc"
                ><p class="mainDesc">Y Axis</p>
                <p class="subDesc">Set Data Fields (Comma separated)</p></td
              >
              <td class="controlElement">
                <input type="text" placeholder="Name" bind:value={d.dataTitle} />
                <br />
                <input
                  type="text"
                  placeholder={chartType === 'scatter' ? '{x: 1, y: 2}, ...' : chartType === 'bubble' ? '{x: 1, y: 2, r: 3}, ...' : chartType === 'sankey' ? '["Oil", 15, "Energy"], ...' : '1, -2, 11, 5'}
                  style="margin-top: 3px;"
                  bind:value={d.data}
                />
              </td>
            </tr>
          {/each}
          <div class="addMoreButtonContainer">
            <button
              on:click={() => (data = [...data, { data: "", dataTitle: "" }])}
              >Add more</button
            >
          </div>
        </table>
        <hr />
        <CollapsibleSection headerText={'Line of Best Fit (Line chart only)'} >
          <hr>
          <table style="width:100%">
            <tr>
              <td class="desc"
              ><p class="mainDesc">Line of Best Fit</p>
                <p class="subDesc">Create a line of best fit</p></td
              ><td class="controlElement"
            ><input
                    type="checkbox"
                    class="task-list-item-checkbox"
                    style="width: 16px; height: 16px"
                    bind:checked={bestFit}
            /></td
            >
            </tr>
            <tr>
              <td class="desc"
              ><p class="mainDesc">Best Fit Line ID</p>
                <p class="subDesc">The line ID used to create the line of best fit</p></td
              ><td class="controlElement"
            ><input
                    type="text"
                    placeholder="0"
                    style="width: 26px; height: 32px"
                    bind:value={bestFitNumber}
            /><br />
            </tr>
            <tr>
              <td class="desc"
              ><p class="mainDesc">Line of Best Fit Title</p>
                <p class="subDesc">The title for the line of best fit</p></td
              ><td class="controlElement">
              <input
                      type="text"
                      placeholder="Line of Best Fit"
                      style="width: 96px; height: 32px"
                      bind:value={bestFitTitle}
              /><br />
            </tr>
          </table>
        </CollapsibleSection>
      {:else if dataSource === 'table'}
        <table style="width:100%">
          <tr>
            <td class="desc"
              ><p class="mainDesc">Block ID</p>
              <p class="subDesc">Table block ID (e.g., ^table-data)</p></td
            >
            <td class="controlElement">
              <input
                type="text"
                placeholder="^table-data"
                bind:value={tableId}
                style="width: 200px;"
              /><br />
            </td>
          </tr>
          <tr>
            <td class="desc"
              ><p class="mainDesc">File (Optional)</p>
              <p class="subDesc">Leave empty for current file, or use filename/path</p></td
            >
            <td class="controlElement">
              <input
                type="text"
                placeholder="other-note or path/to/note.md"
                bind:value={file}
                style="width: 200px;"
              /><br />
            </td>
          </tr>
          <tr>
            <td class="desc"
              ><p class="mainDesc">Table Layout</p>
              <p class="subDesc">How data is organized in table</p></td
            ><td class="controlElement"
              ><select
                name="Table Layout"
                class="dropdown"
                bind:value={layout}
              >
                <option value="columns">Columns (default)</option>
                <option value="rows">Rows</option>
              </select></td
            >
          </tr>
          <tr>
            <td class="desc"
              ><p class="mainDesc">Select Columns/Rows</p>
              <p class="subDesc">
                {#if chartType === 'scatter'}
                  Format: x_col, y_col, series_col (optional)
                {:else if chartType === 'bubble'}
                  Format: x_col, y_col, r_col, series_col (optional)
                {:else if chartType === 'sankey'}
                  Format: from_col, flow_col, to_col, color_col (optional)
                {:else}
                  Format: label_col, data_col1, data_col2... (assignment mode)
                {/if}
              </p></td
            >
            <td class="controlElement">
              <input
                type="text"
                placeholder={chartType === 'scatter' ? 'X, Y, Series' : chartType === 'bubble' ? 'X, Y, Radius, Series' : chartType === 'sankey' ? 'From, Flow, To' : 'Category, Sales, Revenue'}
                bind:value={fileSelect}
                style="width: 200px;"
              /><br />
            </td>
          </tr>
        </table>
        <hr />
        <div class="csv-info">
          <p><strong>Table Format Tips:</strong></p>
          <ul>
            <li><strong>Block ID:</strong> Add <code>^block-id</code> after your table in markdown</li>
            {#if chartType === 'scatter'}
              <li><strong>Auto-detect:</strong> First 2-3 columns are X, Y, Series (optional)</li>
              <li><strong>With select:</strong> Specify column names for X, Y, and optional Series</li>
            {:else if chartType === 'bubble'}
              <li><strong>Auto-detect:</strong> First 3-4 columns are X, Y, Radius, Series (optional)</li>
              <li><strong>With select:</strong> Specify column names for X, Y, Radius, and optional Series</li>
              <li><strong>bubbleScale:</strong> Control bubble size (tiny/small/medium/large/huge)</li>
            {:else if chartType === 'sankey'}
              <li><strong>Default:</strong> First 3 columns are From, Flow, To</li>
              <li><strong>With select:</strong> Specify column names for From, Flow, To, Color (optional)</li>
            {:else}
              <li><strong>Assignment Mode (NEW!):</strong> First selected = labels, rest = data series</li>
              <li><strong>Columns layout:</strong> Select any columns including first column</li>
              <li><strong>Rows layout:</strong> Select any rows as label row and data rows</li>
              <li><strong>Example:</strong> <code>select: [Product, Q1 Sales, Q2 Sales]</code></li>
              <li><strong>Without select:</strong> First column/row = labels, rest = data (default)</li>
            {/if}
            <li>Chart will auto-reload when table changes</li>
          </ul>
        </div>
      {:else if dataSource === 'csv'}
        <table style="width:100%">
          <tr>
            <td class="desc"
              ><p class="mainDesc">CSV File</p>
              <p class="subDesc">Filename with .csv extension</p></td
            >
            <td class="controlElement">
              <input
                type="text"
                placeholder="data.csv or path/to/data.csv"
                bind:value={file}
                style="width: 200px;"
              /><br />
            </td>
          </tr>
          {#if chartType !== 'scatter' && chartType !== 'bubble' && chartType !== 'sankey'}
          <tr>
            <td class="desc"
              ><p class="mainDesc">CSV Layout</p>
              <p class="subDesc">How data is organized in CSV</p></td
            ><td class="controlElement"
              ><select
                name="CSV Layout"
                class="dropdown"
                bind:value={layout}
              >
                <option value="columns">Columns (default)</option>
                <option value="rows">Rows</option>
              </select></td
            >
          </tr>
          {/if}
          <tr>
            <td class="desc"
              ><p class="mainDesc">Select Columns{layout === 'rows' ? '/Rows' : ''}</p>
              <p class="subDesc">
                {#if chartType === 'scatter'}
                  Format: x_col, y_col, series_col (optional)
                {:else if chartType === 'bubble'}
                  Format: x_col, y_col, r_col, series_col (optional)
                {:else if chartType === 'sankey'}
                  Format: from_col, flow_col, to_col, color_col (optional)
                {:else}
                  Format: label_col, data_col1, data_col2... (assignment mode)
                {/if}
              </p></td
            >
            <td class="controlElement">
              <input
                type="text"
                placeholder={chartType === 'scatter' ? 'X, Y, Series' : chartType === 'bubble' ? 'X, Y, Radius, Series' : chartType === 'sankey' ? 'From, Flow, To' : 'Category, Sales, Revenue'}
                bind:value={fileSelect}
                style="width: 200px;"
              /><br />
            </td>
          </tr>
        </table>
        <hr />
        <div class="csv-info">
          <p><strong>CSV Format Tips:</strong></p>
          <ul>
            {#if chartType === 'scatter'}
              <li><strong>Auto-detect:</strong> First 2-3 columns are X, Y, Series (optional)</li>
              <li><strong>Manual select:</strong> Specify column names for X, Y, and optional Series</li>
            {:else if chartType === 'bubble'}
              <li><strong>Auto-detect:</strong> First 3-4 columns are X, Y, Radius, Series (optional)</li>
              <li><strong>Manual select:</strong> Specify column names for X, Y, Radius, and optional Series</li>
              <li><strong>bubbleScale:</strong> Control bubble size (tiny/small/medium/large/huge)</li>
            {:else if chartType === 'sankey'}
              <li><strong>Default:</strong> First 3 columns are From, Flow, To</li>
              <li><strong>Custom:</strong> Use select to choose specific columns</li>
              <li><strong>With colors:</strong> Add 4th column for node colors (hex supported)</li>
            {:else}
              <li><strong>Assignment Mode (NEW!):</strong> First selected = labels, rest = data series</li>
              <li><strong>Columns layout:</strong> Select which column becomes labels, rest become data</li>
              <li><strong>Rows layout:</strong> Select which row becomes labels, rest become data</li>
              <li><strong>Example:</strong> <code>select: [Product, Q1 Sales, Q2 Sales]</code></li>
              <li><strong>Without select:</strong> First column/row = labels, rest = data (default)</li>
            {/if}
            <li>Use just filename (e.g., "data.csv") or full path</li>
            <li>Chart will auto-reload when CSV file changes</li>
          </ul>
        </div>
      {/if}
    </div>
    <div class="chartPreview">
      <div id="preview" bind:this={previewElement} />
    </div>
  </div>
  <hr />
</div>
<div style="display: flex; justify-content: center; align-items: center;">
  <button class="mod-cta" on:click={insertChart}>Insert Chart</button>
</div>

<style>
  .addMoreButtonContainer {
    display: flex;
    justify-content: flex-end;
    margin-top: 0.4rem;
  }

  .subDesc {
    font-size: smaller;
    opacity: 0.5;
    margin: 0;
  }
  .desc {
    padding-right: 1em;
  }
  .mainDesc {
    margin: 0;
  }
  table {
    margin: auto;
  }
  .controlElement {
    text-align: center;
  }
  .chart-modal {
    overflow-y: auto;
  }
  .modalColumn {
    display: flex;
    gap: 2em;
  }
  .chartPreview {
    width: 30vw;
    display: flex;
    justify-content: center;
    align-items: center;
  }
  .csv-info {
    background-color: var(--background-secondary);
    padding: 1rem;
    border-radius: 0.5rem;
    margin-top: 0.5rem;
  }
  .csv-info ul {
    margin: 0.5rem 0 0 1.5rem;
    padding: 0;
  }
  .csv-info li {
    margin: 0.3rem 0;
    font-size: 0.9em;
  }
  code {
    background-color: var(--background-modifier-border);
    padding: 0.1em 0.3em;
    border-radius: 0.2em;
    font-family: var(--font-monospace);
    font-size: 0.9em;
  }
  pre {
    background-color: var(--background-modifier-border);
    padding: 0.5em;
    border-radius: 0.3em;
    overflow-x: auto;
  }
</style>