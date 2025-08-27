'use strict';

const fs = require('fs');
const path = require('path');

// Optional dependency: tesseract.js for OCR when available
let Tesseract;
try {
  // Lazy require so app still runs if not installed
  Tesseract = require('tesseract.js');
} catch (_) {
  Tesseract = null;
}

/**
 * Perform OCR on an image or PDF file. If OCR engine is unavailable,
 * returns an empty string safely.
 *
 * @param {string} filePath - Absolute or relative path to the file
 * @param {Object} [options]
 * @param {string} [options.lang='eng'] - Language code for OCR
 * @param {number} [options.timeoutMs=60000] - Timeout for OCR in milliseconds
 * @returns {Promise<string>} Extracted text
 */
async function extractText(filePath, options = {}) {
  const { lang = 'eng', timeoutMs = 60000 } = options;

  // Ensure file exists
  await new Promise((resolve, reject) => {
    fs.access(filePath, fs.constants.R_OK, (err) => (err ? reject(err) : resolve()));
  });

  // If tesseract not available, return empty text gracefully
  if (!Tesseract) {
    return '';
  }

  // Tesseract works best on images; PDFs require conversion which we skip here
  const ext = path.extname(filePath).toLowerCase();
  const isPdf = ext === '.pdf';
  if (isPdf) {
    // For PDFs, we would normally render to images per page. As a simple
    // fallback, we currently do not OCR PDFs and return empty string.
    return '';
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const result = await Tesseract.recognize(filePath, lang, { signal: controller.signal });
    return (result && result.data && result.data.text) ? result.data.text.trim() : '';
  } catch (error) {
    // On timeout or error, return empty text so the API remains robust
    return '';
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  extractText
};



