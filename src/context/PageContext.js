import { createContext, useContext } from 'react';

/** The page that the Frontend modules look at, and the changes made to it. See usePageState(). */
export const PageContext = createContext(null);
export const usePage = () => useContext(PageContext);
