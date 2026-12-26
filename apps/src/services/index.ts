/**
 * 服务层公共出口，集中暴露基础业务服务。
 * 复用约定：调用方统一从 @apps/services 导入，避免直接引用具体服务文件。
 * 关键约束：服务实现只依赖统一请求工具，不在服务层维护认证状态。
 */
export { authService } from './auth.service'
export { contentAdminService, publicContentService } from './content.service'
export { dashboardService } from './dashboard.service'
export { loginLogService, type LoginLogQueryInput } from './login-log.service'
export {
    fetchPublicOptions,
    optionsAdminService,
    type CreateOptionInput,
    type OptionDto,
    type OptionExportItem,
    type OptionGroupMap,
    type OptionHistoryAction,
    type OptionHistoryItem,
    type OptionHistoryListResult,
    type OptionImportResult,
    type PublicOptionValues,
    type TestConnectionResult,
} from './options.service'
export { staticSitesService, uploadPackageToSignedUrl } from './static-site.service'
export { snapshotService, type SnapshotListInput } from './snapshot.service'
export { systemService, type LogQueryInput } from './system.service'
export { adminRoleService, adminUserService } from './user.service'
export { fileService } from '../../../modules/file/services/file.service'
export { uploadFileToLibrary } from '../../../modules/file/services/file-upload'
