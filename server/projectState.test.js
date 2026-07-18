import test from 'node:test';
import assert from 'node:assert/strict';
import { addProject, deleteProject } from '../src/projectState.js';

test('addProject appends a new project with the provided details', () => {
  const projects = [{ id: 1, name: 'Existing', icon: '✦', color: '#6558d9', sources: 3, progress: 42, due: 'Aug 30' }];

  const next = addProject(projects, { name: 'New project', color: '#2f8e7d', progress: 10, due: 'Sep 10' });

  assert.equal(next.length, 2);
  assert.equal(next[1].name, 'New project');
  assert.equal(next[1].progress, 10);
  assert.equal(next[1].sources, 0);
});

test('deleteProject removes the requested project', () => {
  const projects = [
    { id: 1, name: 'Existing', icon: '✦', color: '#6558d9', sources: 3, progress: 42, due: 'Aug 30' },
    { id: 2, name: 'Delete me', icon: '◈', color: '#dc7654', sources: 1, progress: 18, due: 'Sep 1' },
  ];

  const next = deleteProject(projects, 2);

  assert.equal(next.length, 1);
  assert.equal(next[0].id, 1);
  assert.ok(next.every((project) => project.id !== 2));
});
