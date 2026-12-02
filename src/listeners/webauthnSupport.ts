/*
 * This file is part of the @silarhi/app-js package.
 *
 * (c) SILARHI <dev@silarhi.fr>
 *
 * This source file is subject to the MIT license that is bundled
 * with this source code in the file LICENSE.
 */

/**
 * What `webauthn()` and `passkeyLogin()` share: their messages, how a failure
 * is told, and the JSON of the ceremonies. Not exported by the package.
 */

import type { ConnectContext } from '../types'

export interface WebauthnMessages {
    /** The browser has no WebAuthn. */
    unsupported: string
    /** Cancelled, timed out, or no matching passkey: the browser does not tell which. */
    notAllowed: string
    /** A registration of a passkey the account already has. */
    alreadyRegistered: string
    /** Options missing, not JSON, or without a challenge (or a user id to register): a bug of the page. */
    invalidOptions: string
    /** The server refused the passkey of a login (`passkeyLogin()`): unknown, or not verified on the device. */
    refused: string
    /** Any other failure, given the browser's message. */
    failed: (message: string) => string
}

export const WEBAUTHN_MESSAGES: WebauthnMessages = {
    unsupported: 'Your browser does not support passkeys.',
    notAllowed: 'The passkey was not used: try again.',
    alreadyRegistered: 'This passkey is already registered on your account.',
    invalidOptions: 'Passkeys are not available on this page.',
    refused: 'This passkey could not sign you in.',
    failed: (message) => `The passkey failed: ${message}`,
}

/** Why a ceremony failed, as `onError` receives it. */
export interface WebauthnFailure {
    /** The message key, among `WebauthnMessages`. */
    reason: keyof WebauthnMessages
    /** The message to show, from the listener's `messages`. */
    message: string
    /** What was thrown, when something was. */
    error?: unknown
}

/** Shows a failure: an `onError` option of the listeners. */
export type WebauthnErrorHandler<E extends Element> = (
    element: E,
    failure: WebauthnFailure,
    context: ConnectContext
) => void

/**
 * The default `onError`: the failure's message in the element's
 * `[data-webauthn-error]`, unhidden. Without one, nothing is shown.
 */
export function showFailure(element: Element, { message }: WebauthnFailure): void {
    const errorElement = element.querySelector<HTMLElement>('[data-webauthn-error]')
    if (errorElement) {
        errorElement.textContent = message
        errorElement.hidden = false
    }
}

/** Hides what `showFailure()` showed. */
export function hideFailure(element: Element): void {
    const errorElement = element.querySelector<HTMLElement>('[data-webauthn-error]')
    if (errorElement) {
        errorElement.hidden = true
    }
}

/** The name of what a ceremony threw: a DOMException is not always an Error instance. */
export function errorName(error: unknown): string {
    return typeof error === 'object' && error !== null && typeof (error as { name?: unknown }).name === 'string'
        ? (error as { name: string }).name
        : ''
}

/**
 * The failure of a ceremony the browser refused, or `null` when there is
 * nothing to tell (aborted: the page was left, or a newer ceremony took over).
 * `InvalidStateError` only means "already registered" during a registration.
 */
export function failureOf(error: unknown, register: boolean, text: WebauthnMessages): WebauthnFailure | null {
    const name = errorName(error)
    if (name === 'AbortError') {
        return null
    }
    if (name === 'NotAllowedError') {
        return { reason: 'notAllowed', message: text.notAllowed, error }
    }
    if (register && name === 'InvalidStateError') {
        return { reason: 'alreadyRegistered', message: text.alreadyRegistered, error }
    }
    const { message = String(error) } = (typeof error === 'object' && error !== null ? error : {}) as {
        message?: string
    }

    return { reason: 'failed', message: text.failed(message), error }
}

/** A credential descriptor as the server sends it: its id in base64url */
type CredentialDescriptorJson = Omit<PublicKeyCredentialDescriptor, 'id'> & { id: string }

/** The options of a registration as the server sends them: every binary value in base64url */
export type CreationOptionsJson = Omit<
    PublicKeyCredentialCreationOptions,
    'challenge' | 'user' | 'excludeCredentials'
> & {
    challenge: string
    user: Omit<PublicKeyCredentialUserEntity, 'id'> & { id: string }
    excludeCredentials?: CredentialDescriptorJson[]
}

/** The options of a login as the server sends them: binary values in base64url */
export type WebauthnRequestOptionsJson = Omit<PublicKeyCredentialRequestOptions, 'challenge' | 'allowCredentials'> & {
    challenge: string
    allowCredentials?: CredentialDescriptorJson[]
}

/**
 * The parts of `PublicKeyCredential` that not every browser has: the JSON
 * parsers (missing before iOS 18.4) and the capabilities.
 */
interface PublicKeyCredentialStatics {
    parseCreationOptionsFromJSON?: (options: unknown) => PublicKeyCredentialCreationOptions
    parseRequestOptionsFromJSON?: (options: unknown) => PublicKeyCredentialRequestOptions
    getClientCapabilities?: () => Promise<Record<string, boolean | undefined>>
    isConditionalMediationAvailable?: () => Promise<boolean>
}

const statics = (): PublicKeyCredentialStatics => window.PublicKeyCredential as unknown as PublicKeyCredentialStatics

/** Whether the browser has WebAuthn at all */
export function hasWebauthn(): boolean {
    return typeof window.PublicKeyCredential === 'function'
}

/**
 * Whether the browser offers passkeys in the autofill of a field with
 * `autocomplete="… webauthn"`: `getClientCapabilities()` first, then
 * `isConditionalMediationAvailable()`. A browser that answers neither is
 * unknown, so it is not asked (a conditional request there would never end).
 * Only for a browser with WebAuthn (`hasWebauthn()`).
 */
export async function hasConditionalMediation(): Promise<boolean> {
    const { getClientCapabilities, isConditionalMediationAvailable } = statics()
    try {
        const capability = (await getClientCapabilities?.call(window.PublicKeyCredential))?.conditionalGet
        if (capability !== undefined) {
            return capability
        }

        return (await isConditionalMediationAvailable?.call(window.PublicKeyCredential)) ?? false
    } catch {
        return false
    }
}

// WebAuthn sends every binary value in base64url (RFC 4648 §5); the browser API wants and returns ArrayBuffers
function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
    const base64 = value.replace(/-/g, '+').replace(/_/g, '/')

    return Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')), (c) => c.charCodeAt(0))
}

function toBase64Url(buffer: ArrayBuffer): string {
    return btoa(String.fromCharCode(...new Uint8Array(buffer)))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '')
}

function decodeCredentials(credentials?: CredentialDescriptorJson[]): PublicKeyCredentialDescriptor[] | undefined {
    return credentials?.map((credential) => ({ ...credential, id: fromBase64Url(credential.id) }))
}

/**
 * The browser's parse of the options, or `null` without a parser or when it
 * refuses them: it wants strict base64url, older servers send padded base64,
 * which the decoding below still reads.
 */
function parseNatively<T>(parser: ((options: unknown) => T) | undefined, options: object): T | null {
    try {
        return parser ? parser.call(window.PublicKeyCredential, options) : null
    } catch {
        return null
    }
}

/** The options of a registration for `navigator.credentials.create()`: the browser's parser when it has one */
export function decodeCreationOptions(options: CreationOptionsJson): PublicKeyCredentialCreationOptions {
    const native = parseNatively(statics().parseCreationOptionsFromJSON, options)
    if (native) {
        return native
    }

    return {
        ...options,
        challenge: fromBase64Url(options.challenge),
        user: { ...options.user, id: fromBase64Url(options.user.id) },
        excludeCredentials: decodeCredentials(options.excludeCredentials),
    }
}

/** The options of a login for `navigator.credentials.get()`: the browser's parser when it has one */
export function decodeRequestOptions(options: WebauthnRequestOptionsJson): PublicKeyCredentialRequestOptions {
    const native = parseNatively(statics().parseRequestOptionsFromJSON, options)
    if (native) {
        return native
    }

    return {
        ...options,
        challenge: fromBase64Url(options.challenge),
        allowCredentials: decodeCredentials(options.allowCredentials),
    }
}

/** A credential as JSON, binary values in base64url: the browser's `toJSON()` when it has one */
export function encodeCredential(credential: PublicKeyCredential): object {
    const native = (credential as { toJSON?: () => object }).toJSON
    if (typeof native === 'function') {
        return native.call(credential)
    }

    const response = credential.response as AuthenticatorResponse &
        Partial<AuthenticatorAttestationResponse> &
        Partial<Omit<AuthenticatorAssertionResponse, 'userHandle'>> & { userHandle?: ArrayBuffer | null }
    const encoded: { id: string; type: string; rawId: string; response: Record<string, unknown> } = {
        id: credential.id,
        type: credential.type,
        rawId: toBase64Url(credential.rawId),
        response: { clientDataJSON: toBase64Url(response.clientDataJSON) },
    }

    for (const name of ['attestationObject', 'authenticatorData', 'signature', 'userHandle'] as const) {
        const value = response[name]
        if (value) {
            encoded.response[name] = toBase64Url(value)
        }
    }
    if (typeof response.getTransports === 'function') {
        encoded.response.transports = response.getTransports()
    }

    return encoded
}
