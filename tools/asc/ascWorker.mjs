// Runs the AssemblyScript compiler in a worker thread. Loading asc installs its portable runtime on its own realm's
// globalThis (Array.prototype.sort, Math, i32...), so it is kept out of the realm the game's TypeScript runs in.
//
// asc compiles lazily: of a file it is given, only top-level code, exported functions and what they reach; a class
// nobody constructs, a method nobody calls, is never checked. Here every entry file is compiled whole instead: each
// function, enum, global and class it declares, with its constructor, methods, accessors and statics. A generic one is
// compiled once with each type parameter set to its constraint (`T extends Poolable`: Poolable) or to Object if it has
// none, which checks its body as far as it treats its T as any reference would. Files the entries import stay lazy:
// they are checked only as far as the entries use them.
import asc from 'assemblyscript/asc';
import { CommonFlags, Compiler } from 'assemblyscript';
import { parentPort } from 'node:worker_threads';

/** asc's ElementKind, as numbers (a const enum in its typings). */
const Kind = { GLOBAL: 0, ENUM: 2, FUNCTION_PROTOTYPE: 4, CLASS_PROTOTYPE: 6, PROPERTY_PROTOTYPE: 10, NAMESPACE: 12 };
/** asc's SourceKind for a file named on the command line. */
const USER_ENTRY = 1;
/** asc's ReportMode for a resolution whose failure should say nothing. */
const SWALLOW = 1;

const compiledWhole = new WeakSet();
const compileModuleExports = Compiler.prototype.compileModuleExports;
Compiler.prototype.compileModuleExports = function (file) {
    compileModuleExports.call(this, file);
    if (file.source.sourceKind !== USER_ENTRY || compiledWhole.has(file)) return;
    compiledWhole.add(file);
    for (const element of file.members?.values() ?? []) compileWhole(this, file, element);
};

function compileWhole(compiler, file, element) {
    if (element.declaration?.range.source !== file.source) return; // an import
    const resolver = compiler.program.resolver;
    switch (element.kind) {
        case Kind.GLOBAL:
            compiler.compileGlobal(element);
            break;
        case Kind.ENUM:
            compiler.compileEnum(element);
            break;
        case Kind.FUNCTION_PROTOTYPE: {
            if (element.is(CommonFlags.Ambient) || element.is(CommonFlags.Abstract)) break;
            const instance = resolver.resolveFunction(element, standIns(compiler, element));
            if (instance !== null) compiler.compileFunction(instance);
            break;
        }
        case Kind.PROPERTY_PROTOTYPE: {
            const property = resolver.resolveProperty(element);
            if (property?.getterInstance) compiler.compileFunction(property.getterInstance);
            if (property?.setterInstance) compiler.compileFunction(property.setterInstance);
            break;
        }
        case Kind.CLASS_PROTOTYPE: {
            for (const member of element.members?.values() ?? []) compileWhole(compiler, file, member);
            const instance = resolver.resolveClass(element, standIns(compiler, element));
            if (instance === null) break;
            if (!element.is(CommonFlags.Abstract)) compiler.ensureConstructor(instance, element.declaration);
            for (const member of instance.members?.values() ?? []) compileWhole(compiler, file, member);
            break;
        }
        case Kind.NAMESPACE:
            for (const member of element.members?.values() ?? []) compileWhole(compiler, file, member);
            break;
    }
}

/** Null for a declaration that isn't generic; for one that is, a type for each parameter (Object for a constraint asc can't resolve). */
function standIns(compiler, element) {
    if (!element.is(CommonFlags.Generic)) return null;
    const program = compiler.program;
    const types = [];
    for (const parameter of element.typeParameterNodes ?? []) {
        const constraint = parameter.extendsType === null ? null : program.resolver.resolveType(parameter.extendsType, null, element.parent, null, SWALLOW);
        types.push(constraint ?? program.objectInstance.type);
    }
    return types;
}

function sink() {
    const chunks = [];
    return {
        write(chunk) {
            chunks.push(typeof chunk === 'string' ? chunk : new TextDecoder().decode(chunk));
            return true;
        },
        toString() {
            return chunks.join('');
        },
    };
}

parentPort.on('message', async ({ id, argv }) => {
    const stdout = sink();
    const stderr = sink();
    try {
        const result = await asc.main(argv, { stdout, stderr });
        parentPort.postMessage({ id, ok: result.error === null, errors: stderr.toString() });
    } catch (error) {
        parentPort.postMessage({ id, ok: false, errors: `${stderr.toString()}\n${error.stack}` });
    }
});
