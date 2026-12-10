// The custom bundle of Plotly.js: the core and the three traces the explorer draws,
// about a third of the whole library. Only src/lib/plots imports Plotly.
import Plotly from 'plotly.js/lib/core';
import bar from 'plotly.js/lib/bar';
import heatmap from 'plotly.js/lib/heatmap';
import scattergl from 'plotly.js/lib/scattergl';

Plotly.register([scattergl, bar, heatmap]);

export default Plotly;
