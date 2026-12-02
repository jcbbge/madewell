// Darwin /dev/fd duplicates descriptors but cannot resolve children or enumerate
// directories. Use libc's descriptor-relative APIs, never cwd or rebuilt paths.
import { closeSync, constants } from 'node:fs'
import { createRequire as nativeRequire } from 'node:module'
import { getSystemErrorName } from 'node:util'
import { MadeWellError } from './errors.ts'

const recovery = [{ run: 'mw', why: 'Restore the installed runtime dependencies, including the matching Koffi macOS optional binary, and inspect the explicit root/package grant. No pathname fallback is allowed.' }]
const invalid = (message: string, context: Record<string, unknown>): never => {
	throw new MadeWellError({ code: 'portable_invalid', message, context, next: recovery })
}

function loadDarwin() {
	if (process.platform !== 'darwin' || !['arm64', 'x64'].includes(process.arch)) {
		throw new MadeWellError({ code: 'portable_unreadable', message: 'Unsupported Darwin reader architecture.', context: { platform: process.platform, architecture: process.arch }, next: recovery })
	}
	const ffi = nativeRequire(import.meta.url)('koffi') as typeof import('koffi')
	const libc = ffi.load('/usr/lib/libSystem.B.dylib')
	// Apple sys/stat.h and sys/dirent.h, 64-bit inode ABI on arm64 and x86_64.
	const timespec = ffi.struct({ seconds: 'int64_t', nanoseconds: 'int64_t' })
	const stat = ffi.struct({
		device: 'int32_t', mode: 'uint16_t', links: 'uint16_t', inode: 'uint64_t', uid: 'uint32_t', gid: 'uint32_t', rdev: 'int32_t',
		access: timespec, modified: timespec, changed: timespec, birth: timespec,
		size: 'int64_t', blocks: 'int64_t', blockSize: 'int32_t', flags: 'uint32_t', generation: 'uint32_t', spare: 'int32_t', reserved: 'int64_t[2]',
	})
	const dirent = ffi.struct({ inode: 'uint64_t', offset: 'uint64_t', length: 'uint16_t', nameLength: 'uint16_t', type: 'uint8_t' })
	const inodeSymbol = (name: string) => process.arch === 'x64' ? `${name}$INODE64` : name
	const openat = libc.func('int openat(int fd, const char *path, int flags, ...)')
	const fstatat = libc.func(inodeSymbol('fstatat'), 'int', ['int', 'str', ffi.out(ffi.pointer(stat)), 'int'])
	const fdopendir = libc.func(inodeSymbol('fdopendir'), 'void *', ['int'])
	const readdir = libc.func(inodeSymbol('readdir'), 'void *', ['void *'])
	const closedir = libc.func('int closedir(void *stream)')
	const failed = (syscall: string): never => {
		const ioCode = getSystemErrorName(-ffi.errno())
		throw new MadeWellError({ code: ['ELOOP', 'ENOTDIR'].includes(ioCode) ? 'portable_invalid' : 'portable_unreadable',
			message: 'Could not safely read the explicitly granted local material.', context: { syscall, ioCode }, next: recovery })
	}
	const basename = (name: string) => {
		if (!name || name === '.' || name === '..' || /[\/\0]/.test(name)) invalid('A native child must be one local basename.', { name })
	}
	const kind = (parent: number, name: string) => {
		const result: { mode?: number } = {}
		// AT_SYMLINK_NOFOLLOW from Darwin sys/fcntl.h. Never follow even a leaf link.
		if (fstatat(parent, name, result, 0x0020) < 0) failed('fstatat')
		return result.mode! & 0o170000
	}
	const open = (parent: number, name: string, directory: boolean) => {
		basename(name)
		if (!directory && kind(parent, name) !== 0o100000) invalid('Only regular files may be read; symlinks and special files are refused.', { name })
		// O_CLOEXEC is not exposed by Node on every release. Darwin fcntl.h: 0x01000000.
		const flags = constants.O_RDONLY | constants.O_NOFOLLOW | 0x01000000 | (directory ? constants.O_DIRECTORY : constants.O_NONBLOCK)
		const fd = openat(parent, name, flags) as number
		if (fd < 0) failed('openat')
		return fd
	}
	const entries = (parent: number) => {
		// A fresh open description keeps repeated manifest walks independent.
		const fd = openat(parent, '.', constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW | 0x01000000) as number
		if (fd < 0) failed('openat')
		const stream = fdopendir(fd)
		if (stream === null) {
			const error = ffi.errno()
			closeSync(fd)
			ffi.errno(error)
			failed('fdopendir')
		}
		const result: { name: string; isDirectory(): boolean; isFile(): boolean }[] = []
		try {
			for (;;) {
				ffi.errno(0)
				const pointer = readdir(stream)
				if (pointer === null) { if (ffi.errno()) failed('readdir'); break }
				const entry = ffi.decode(pointer, dirent) as { length: number; nameLength: number; type: number }
				if (entry.nameLength < 1 || entry.nameLength > 1023 || entry.length < 21 + entry.nameLength + 1) invalid('Invalid native directory entry.', { length: entry.length, nameLength: entry.nameLength })
				// d_name begins at byte 21. Copy only this record's bounded name now.
				const name = ffi.decode(pointer, 21, 'char', entry.nameLength) as string
				if (name === '.' || name === '..') continue
				basename(name)
				let type = entry.type << 12
				const mode = () => type || (type = kind(parent, name))
				result.push({ name, isDirectory: () => mode() === 0o040000, isFile: () => mode() === 0o100000 })
			}
		} finally { closedir(stream) }
		return result
	}
	return { open, entries }
}

let reader: ReturnType<typeof loadDarwin> | undefined
export const darwinReader = () => reader ??= loadDarwin()
