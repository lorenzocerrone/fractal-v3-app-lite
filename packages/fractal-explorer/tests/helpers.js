// What the tests of the page share: the requests that the data server saw, and the
// page helpers of the explorers (explorer-core/testing/page.js).
import { expect } from '@playwright/test';
import { dataRequests, pageHelpers } from 'explorer-core/testing/page.js';
import { DATA } from '../playwright.config.js';

export const { clearRequests, requests } = dataRequests(DATA);
export const { catalogueRows, fact, exploreUrl, ready, heatmap, urlView, sameNumbers, clickPoint } = pageHelpers(expect);
