/**
 * Copy static files to dist directory
 * This copies HTML, CSS, and other non-TypeScript files
 */

const fs = require('fs');
const path = require('path');

const srcDir = path.join(__dirname, '..', 'src');
const distDir = path.join(__dirname, '..', 'dist');

// Ensure dist directories exist
const dirsToCreate = [
  path.join(distDir, 'renderer'),
  path.join(distDir, 'main'),
];

for (const dir of dirsToCreate) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

// Files to copy
const staticFiles = [
  {
    src: path.join(srcDir, 'renderer', 'index.html'),
    dest: path.join(distDir, 'renderer', 'index.html'),
  },
  {
    src: path.join(srcDir, 'renderer', 'styles.css'),
    dest: path.join(distDir, 'renderer', 'styles.css'),
  },
  {
    src: path.join(srcDir, 'renderer', 'app.js'),
    dest: path.join(distDir, 'renderer', 'app.js'),
  },
];

// Copy files
for (const { src, dest } of staticFiles) {
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, dest);
    console.log(`Copied: ${path.relative(process.cwd(), src)} -> ${path.relative(process.cwd(), dest)}`);
  } else {
    console.warn(`Warning: Source file not found: ${src}`);
  }
}

console.log('Static files copied successfully.');
