// Turns an API error into a sentence the user can act on. The API answers in English with a stable "code"
// (backend app/errors.py); Vietnamese users get the translation below, English users the API text.
// Looked up by code first; by the English text only when an answer has no code (an older API).
import { ApiError } from './api'
import { useI18n } from './i18n'

// [code, the API's English message, Vietnamese]
const VI: [string, string, string][] = [
  ['wrong_password', 'Current password is wrong', 'Mật khẩu hiện tại không đúng.'],
  ['bad_nifti_header', 'Invalid voxel spacing or orientation in the header', 'Header của file có kích thước voxel hoặc hướng ảnh không hợp lệ.'],
  ['mask_wrong_case', 'Mask version does not belong to this case', 'Phiên bản mask không thuộc ca chụp này.'],
  ['model_unavailable', 'Model not available on the worker', 'Model này hiện không chạy được trên máy xử lý.'],
  ['not_nifti', 'Not a readable NIfTI file', 'Không đọc được file NIfTI.'],
  ['not_nifti_name', 'Only .nii or .nii.gz files are accepted', 'Chỉ nhận file .nii hoặc .nii.gz.'],
  ['patient_role_locked', 'Patient accounts cannot change role', 'Không được đổi vai trò của tài khoản bệnh nhân.'],
  ['mask_grid_mismatch', 'The edited mask is not on the DWI grid', 'Mask đã sửa không cùng lưới với ảnh DWI.'],
  ['model_unknown', 'Unknown or unavailable model', 'Model không tồn tại hoặc chưa sẵn sàng.'],
  ['cannot_change_own_account', 'You cannot disable or demote your own account', 'Bạn không thể khóa hoặc hạ quyền tài khoản của chính mình.'],
  ['account_disabled', 'Account disabled', 'Tài khoản đã bị khóa. Hãy liên hệ quản trị viên.'],
  ['token_invalid', 'Invalid or expired token', 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.'],
  ['invalid_credentials', 'Invalid username or password', 'Sai tên đăng nhập hoặc mật khẩu.'],
  ['no_refresh_token', 'No refresh token', 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.'],
  ['not_authenticated', 'Not authenticated', 'Bạn cần đăng nhập.'],
  ['session_ended', 'Session ended', 'Phiên đăng nhập đã kết thúc. Hãy đăng nhập lại.'],
  ['forbidden', 'Forbidden', 'Bạn không có quyền làm thao tác này.'],
  ['password_change_required', 'Password change required', 'Bạn cần đổi mật khẩu trước khi tiếp tục.'],
  ['case_not_found', 'Case not found', 'Không tìm thấy ca chụp.'],
  ['deleted_patient_not_found', 'Deleted patient not found', 'Không tìm thấy hồ sơ đã xóa.'],
  ['deleted_case_not_found', 'Deleted case not found', 'Không tìm thấy ca chụp đã xóa.'],
  ['settings_conflict', 'Settings were changed by another administrator; reload to see them', 'Một quản trị viên khác vừa lưu cài đặt. Tải lại để xem bản mới rồi sửa tiếp.'],
  ['jobs_paused', 'New AI jobs are paused by the administrator', 'Quản trị viên đang tạm dừng nhận lượt chạy AI mới.'],
  ['storage_quota', 'Storage quota reached; ask the administrator', 'Đã hết dung lượng lưu ảnh. Hãy báo quản trị viên.'],
  ['idempotency_conflict', 'This Idempotency-Key was used for another patient', 'Yêu cầu bị trùng với một bệnh nhân khác. Tải lại trang rồi thử lại.'],
  ['case_job_active', 'A job is still queued or running for this case', 'Ca này đang có lượt AI chờ hoặc đang chạy. Đợi xong hoặc hủy lượt chờ rồi xóa.'],
  ['approved_delete_locked', 'Withdraw the approval before deleting', 'Ca đã duyệt và bệnh nhân đang xem được. Thu hồi duyệt trước rồi mới xóa.'],
  ['approved_date_locked', 'Withdraw the approval before changing the study date', 'Ca đã duyệt và bệnh nhân đang xem ngày chụp này. Thu hồi duyệt trước rồi mới đổi ngày chụp.'],
  ['image_not_found', 'Image not found', 'Không tìm thấy ảnh.'],
  ['job_not_found', 'Job not found', 'Không tìm thấy lượt chạy AI.'],
  ['mask_not_found', 'Mask not found', 'Không tìm thấy mask.'],
  ['no_region_map', 'No region map for this study', 'Ca chụp này chưa có bản đồ vùng atlas.'],
  ['no_patient_record', 'No patient record', 'Tài khoản chưa gắn với hồ sơ bệnh nhân nào.'],
  ['not_uploaded', 'Not uploaded', 'Chưa tải ảnh này lên.'],
  ['patient_not_found', 'Patient not found', 'Không tìm thấy hồ sơ bệnh nhân.'],
  ['result_not_found', 'Result not found', 'Không tìm thấy kết quả.'],
  ['test_set_not_found', 'Test set not found or empty', 'Không tìm thấy bộ kiểm thử, hoặc bộ kiểm thử trống.'],
  ['patient_no_account', 'This patient has no account', 'Bệnh nhân này chưa có tài khoản.'],
  ['unknown_sequence', 'Unknown sequence', 'Chuỗi xung không hợp lệ.'],
  ['user_not_found', 'User not found', 'Không tìm thấy tài khoản.'],
  ['job_already_active', 'A job is already queued or running for this case', 'Ca này đang có lượt chạy AI chờ hoặc đang chạy.'],
  ['patient_job_active', 'A job is still queued or running for this patient', 'Bệnh nhân này còn lượt chạy AI chưa xong. Hãy đợi xong rồi thử lại.'],
  ['already_approved', 'Already approved; withdraw first', 'Ca đã được duyệt. Hãy hủy duyệt trước.'],
  ['images_locked', 'Images are locked after the AI ran; create a new case for new images', 'Ảnh đã khóa vì AI đã chạy. Muốn dùng ảnh mới, hãy tạo ca chụp mới.'],
  ['not_approved', 'Not approved', 'Ca chưa được duyệt.'],
  ['job_not_cancellable', 'Only a queued job can be cancelled', 'Chỉ hủy được lượt chạy đang chờ, không hủy được lượt đang chạy.'],
  ['patient_code_exists', 'Patient code already exists', 'Mã bệnh nhân đã tồn tại.'],
  ['no_mask_yet', 'Run the AI first; edits start from an existing mask', 'Hãy chạy AI trước; việc sửa bắt đầu từ một mask có sẵn.'],
  ['evaluation_running', 'These models are already being evaluated', 'Các model này đang được đánh giá.'],
  ['patient_account_exists', 'This patient already has an account; reset its password instead', 'Bệnh nhân đã có tài khoản. Hãy đặt lại mật khẩu thay vì tạo mới.'],
  ['mask_not_computed', "This version's volume and regions are not computed yet", 'Phiên bản này chưa tính xong thể tích và vùng não.'],
  ['username_exists', 'Username already exists', 'Tên đăng nhập đã tồn tại.'],
  ['job_running', 'Wait for the running job to finish', 'Hãy đợi lượt chạy AI hiện tại xong.'],
  ['approved_edit_locked', 'Withdraw the approval before editing', 'Hãy hủy duyệt trước khi sửa.'],
  ['approved_run_locked', 'Withdraw the approval before running the AI again', 'Hãy hủy duyệt trước khi chạy lại AI.'],
  ['too_many_attempts', 'Too many failed attempts. Try again later.', 'Đăng nhập sai quá nhiều lần. Hãy thử lại sau.'],
]

// Messages that carry a value: [code, pattern on the English message, Vietnamese with that value]
const VI_PATTERNS: [string, RegExp, (m: RegExpMatchArray) => string][] = [
  ['not_3d', /^Expected one 3D volume, got shape (.+)$/, (m) => `Cần đúng một ảnh 3D, file này có kích thước ${m[1]}.`],
  ['weak_password', /^New password needs at least (\d+) characters/, (m) => `Mật khẩu mới cần ít nhất ${m[1]} ký tự, khác mật khẩu cũ và không chứa tên đăng nhập.`],
  ['upload_first', /^Upload first: (.+)$/, (m) => `Hãy tải lên trước: ${m[1]}.`],
  ['grid_mismatch', /^(\w+) is not on the same grid as (\w+)$/, (m) => `Ảnh ${m[1]} không cùng lưới với ảnh ${m[2]}.`],
  ['username_taken', /^Username (.+) is taken$/, (m) => `Tên đăng nhập ${m[1]} đã có người dùng.`],
  ['file_too_large', /^File is larger than (\d+) MB$/, (m) => `File lớn hơn ${m[1]} MB.`],
]

const BY_CODE = new Map(VI.map(([code, , vi]) => [code, vi]))
const BY_MESSAGE = new Map(VI.map(([, en, vi]) => [en, vi]))

export function translateApiError(code: string | undefined, message: string): string | null {
  const plain = (code && BY_CODE.get(code)) || BY_MESSAGE.get(message)
  if (plain) return plain
  for (const [c, re, fmt] of VI_PATTERNS) {
    if (code && code !== c) continue
    const m = message.match(re)
    if (m) return fmt(m)
  }
  return null
}

export function useErrorText(): (e: unknown) => string {
  const { lang, t } = useI18n()
  return (e) => {
    if (e instanceof ApiError) {
      if (e.status === 422) return t('errInvalid')  // pydantic field errors: the form shows which field
      if (e.status >= 500 && e.status !== 507) return t('errServer')  // 507: storage quota, a message for the user
      return (lang === 'vi' && translateApiError(e.code, e.message)) || e.message
    }
    if (e instanceof TypeError) return t('errNetwork')  // fetch failed: offline or server down
    return String((e as Error)?.message ?? e)
  }
}
