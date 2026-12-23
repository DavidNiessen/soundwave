import { mergeConfig } from 'vite';
import { defineProject } from 'vitest/config';
import vite from './vite.config.ts';

export default mergeConfig(vite, defineProject({ test: { environment: 'node', include: ['tests/**/*.test.ts'] } }));
