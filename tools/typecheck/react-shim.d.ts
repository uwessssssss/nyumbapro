// Used ONLY by check.sh, and only when frontend/node_modules/@types/react is absent.
// Lives outside frontend/ on purpose: the real tsconfig includes **/*.ts, and an
// ambient `declare module "react"` there would collide with real React types.
// Minimal ambient types so the frontend can be type-checked without node_modules.
// Only what the app uses; deliberately loose on JSX, strict on hooks — hooks are
// where row types flow from state into the UI, which is what we want checked.
declare module "react" {
  export type ReactNode = any;
  export type ReactElement = any;
  export type CSSProperties = Record<string, any>;
  export type FormEvent<T = any> = any;
  export type ChangeEvent<T = any> = any;
  export type KeyboardEvent<T = any> = any;
  export type MouseEvent<T = any> = any;
  export type Dispatch<A> = (value: A) => void;
  export type SetStateAction<S> = S | ((prev: S) => S);
  export function useState<S>(initial: S | (() => S)): [S, Dispatch<SetStateAction<S>>];
  export function useState<S = undefined>(): [S | undefined, Dispatch<SetStateAction<S | undefined>>];
  export function useEffect(effect: () => void | (() => void), deps?: readonly unknown[]): void;
  export function useLayoutEffect(effect: () => void | (() => void), deps?: readonly unknown[]): void;
  export function useMemo<T>(factory: () => T, deps: readonly unknown[]): T;
  export function useCallback<T extends (...args: any[]) => any>(cb: T, deps: readonly unknown[]): T;
  export function useRef<T>(initial: T): { current: T };
  export function useRef<T>(initial: T | null): { current: T | null };
  export function useRef<T = undefined>(): { current: T | undefined };
  export function useContext<T>(ctx: Context<T>): T;
  export function createContext<T>(v: T): Context<T>;
  export interface Context<T> { Provider: any; Consumer: any }
  export const Fragment: any;
  export const Suspense: any;
  export function memo<T>(c: T): T;
  export function forwardRef(c: any): any;
  const React: any;
  export default React;
}
declare module "react/jsx-runtime" { export const jsx: any; export const jsxs: any; export const Fragment: any; }
declare module "next/link" { const Link: any; export default Link; }
declare module "next/navigation" {
  export function useRouter(): { push(u: string): void; replace(u: string): void; refresh(): void; back(): void };
  export function usePathname(): string;
  export function useParams(): Record<string, string | string[]>;
  export function useSearchParams(): { get(k: string): string | null };
}
declare module "next/server" { export const NextResponse: any; export type NextRequest = any; }
declare namespace React { type ReactNode = any; type CSSProperties = Record<string, any>; type FormEvent<T = any> = any; type ChangeEvent<T = any> = any; type KeyboardEvent<T = any> = any; type MouseEvent<T = any> = any; }
declare namespace JSX {
  interface IntrinsicElements { [el: string]: any }
  interface Element {}
  interface IntrinsicAttributes { key?: any }
  interface ElementChildrenAttribute { children: {} }
}
declare module "react-dom" { export function createPortal(children: any, container: any): any; }
declare const process: { env: Record<string, string | undefined> };
