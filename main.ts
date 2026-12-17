// Entrypoint for make.fun's Node 22 runtime. The program itself is plain
// JavaScript in main.mjs: loading it this way avoids paying TypeScript
// type-stripping over the whole program on every timed run.
import './main.mjs';
