/** 3D 편집기의 공개 진입점(docs/guides/editor-boundary.md). */
export {default as Editor3D, type Editor3DProps} from '@/Editor3D';
export {default as EditorHostProvider} from '@/host/HostProvider';
export {editor3dI18n} from '@/i18n/resources';
export type {HostMutation, HostQuery, Editor3DHost, SaveErrorKind} from '@/host/host';
