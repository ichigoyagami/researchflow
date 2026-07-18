export function addProject(projects, project) {
  const nextProject = {
    id: project.id ?? Date.now(),
    name: project.name || 'New project',
    icon: project.icon || '✦',
    color: project.color || '#6558d9',
    sources: project.sources ?? 0,
    progress: project.progress ?? 0,
    due: project.due || 'TBD',
    ...project,
  };

  return [...projects, nextProject];
}

export function deleteProject(projects, projectId) {
  return projects.filter((project) => project.id !== projectId);
}
