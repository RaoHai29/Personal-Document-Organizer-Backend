'use strict';

const crypto = require('crypto');

/**
 * Generate a short, unique, URL-safe document identifier.
 * Combines timestamp, random bytes, and optional prefix.
 * Example: DOC-20250318-8f3b9c6a
 *
 * @param {Object} [options]
 * @param {string} [options.prefix] - Optional prefix like 'DOC' or category code
 * @param {number} [options.randomBytes=4] - Number of random bytes (>=3 recommended)
 * @returns {string}
 */
function generateDocumentID(options = {}) {
  const { prefix, randomBytes = 4 } = options;
  const now = new Date();
  const y = String(now.getFullYear());
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const datePart = `${y}${m}${d}`;

  const rand = crypto.randomBytes(Math.max(1, randomBytes)).toString('hex').slice(0, randomBytes * 2);
  const idCore = `${datePart}-${rand}`;
  return prefix ? `${prefix}-${idCore}` : idCore;
}

module.exports = generateDocumentID;



