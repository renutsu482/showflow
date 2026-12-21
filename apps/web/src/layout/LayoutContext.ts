import { createContext, useContext } from 'react';

export interface LayoutActions {
  openNavigation: () => void;
  openSearch: () => void;
}

export const LayoutContext = createContext<LayoutActions>({
  openNavigation: () => {},
  openSearch: () => {},
});

export const useLayout = () => useContext(LayoutContext);
