"""Generate a throwaway tsconfig for check.sh.

Why not just run tsc with files on the command line? Two failure modes, both hit:
  • tsconfig present + CLI files  → TS5112, tsc checks NOTHING, reports success.
  • --ignoreConfig                → drops the "@/*" path alias, so every import of
    our own modules resolved to `any` and cross-file bugs (calling api.units()
    when only api.unitsList() exists) were invisible.
A generated config carries both the alias AND the file list, with no conflict.
"""
import glob, json, os, sys

fe, out, shim = sys.argv[1], sys.argv[2], sys.argv[3]
files = sorted({os.path.abspath(p) for pat in ("app/**/*.ts", "app/**/*.tsx", "components/*.ts",
                "components/*.tsx", "lib/*.ts", "middleware.ts")
                for p in glob.glob(os.path.join(fe, pat), recursive=True)})
real_react = os.path.isdir(os.path.join(fe, "node_modules", "@types", "react"))
cfg = {
    "compilerOptions": {
        "target": "ES2020", "lib": ["dom", "dom.iterable", "esnext"], "strict": True, "noEmit": True,
        "module": "esnext", "moduleResolution": "bundler", "jsx": "preserve", "skipLibCheck": True,
        "esModuleInterop": True, "resolveJsonModule": True, "isolatedModules": True,
        "paths": {"@/*": [os.path.join(fe, "*")]},
    },
    "files": ([] if real_react else [os.path.abspath(shim)]) + files,
}
if real_react:
    cfg["compilerOptions"]["typeRoots"] = [os.path.join(fe, "node_modules", "@types")]
json.dump(cfg, open(out, "w"), indent=1)
print(("real React types" if real_react else "shimmed React types") + f", {len(files)} files")
