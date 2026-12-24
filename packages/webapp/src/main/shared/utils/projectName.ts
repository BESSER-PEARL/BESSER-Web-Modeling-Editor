export const normalizeProjectName = (name: string): string => {
  return name.trim().replace(/\s+/g, '_');
};

/** Whether `name` is the one the editor pre-fills for a new project ("New_Project"). */
export const isDefaultProjectName = (name: string): boolean => /^new[_ ]project$/i.test(name.trim());
