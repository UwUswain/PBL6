"""A stable code next to every error message, so a client can act on an error without matching its English text.

The raise sites keep their messages; the handler in main.py looks the code up here. Messages that carry a value
(f-strings) are matched by pattern. tests/test_webapp_messages.py checks that every message has a code and that the
frontend (lib/errors.ts) knows every code.
"""

import re

CODES = {
    "Not authenticated": "not_authenticated",
    "Invalid or expired token": "token_invalid",
    "Session ended": "session_ended",
    "Account disabled": "account_disabled",
    "Password change required": "password_change_required",
    "Forbidden": "forbidden",
    "No refresh token": "no_refresh_token",
    "Invalid username or password": "invalid_credentials",
    "Too many failed attempts. Try again later.": "too_many_attempts",
    "Current password is wrong": "wrong_password",
    "User not found": "user_not_found",
    "Username already exists": "username_exists",
    "You cannot disable or demote your own account": "cannot_change_own_account",
    "Patient accounts cannot change role": "patient_role_locked",
    "Settings were changed by another administrator; reload to see them": "settings_conflict",
    "Test set not found or empty": "test_set_not_found",
    "Unknown or unavailable model": "model_unknown",
    "These models are already being evaluated": "evaluation_running",
    "Patient not found": "patient_not_found",
    "Case not found": "case_not_found",
    "Patient code already exists": "patient_code_exists",
    "A job is still queued or running for this patient": "patient_job_active",
    "Deleted patient not found": "deleted_patient_not_found",
    "This patient already has an account; reset its password instead": "patient_account_exists",
    "This patient has no account": "patient_no_account",
    "This Idempotency-Key was used for another patient": "idempotency_conflict",
    "Withdraw the approval before changing the study date": "approved_date_locked",
    "A job is still queued or running for this case": "case_job_active",
    "Withdraw the approval before deleting": "approved_delete_locked",
    "Deleted case not found": "deleted_case_not_found",
    "Unknown sequence": "unknown_sequence",
    "Images are locked after the AI ran; create a new case for new images": "images_locked",
    "Storage quota reached; ask the administrator": "storage_quota",
    "Not uploaded": "not_uploaded",
    "New AI jobs are paused by the administrator": "jobs_paused",
    "Model not available on the worker": "model_unavailable",
    "A job is already queued or running for this case": "job_already_active",
    "Withdraw the approval before running the AI again": "approved_run_locked",
    "Job not found": "job_not_found",
    "Only a queued job can be cancelled": "job_not_cancellable",
    "Result not found": "result_not_found",
    "Mask not found": "mask_not_found",
    "No region map for this study": "no_region_map",
    "Withdraw the approval before editing": "approved_edit_locked",
    "Wait for the running job to finish": "job_running",
    "Run the AI first; edits start from an existing mask": "no_mask_yet",
    "The edited mask is not on the DWI grid": "mask_grid_mismatch",
    "Mask version does not belong to this case": "mask_wrong_case",
    "This version's volume and regions are not computed yet": "mask_not_computed",
    "Already approved; withdraw first": "already_approved",
    "Not approved": "not_approved",
    "No patient record": "no_patient_record",
    "Image not found": "image_not_found",
    "Only .nii or .nii.gz files are accepted": "not_nifti_name",
    "Not a readable NIfTI file": "not_nifti",
    "Invalid voxel spacing or orientation in the header": "bad_nifti_header",
}

PATTERNS = [
    (re.compile(r"^New password needs at least \d+ characters"), "weak_password"),
    (re.compile(r"^Username .+ is taken$"), "username_taken"),
    (re.compile(r"^\w+ is not on the same grid as \w+$"), "grid_mismatch"),
    (re.compile(r"^Upload first: .+$"), "upload_first"),
    (re.compile(r"^File is larger than \d+ MB$"), "file_too_large"),
    (re.compile(r"^Expected one 3D volume, got shape .+$"), "not_3d"),
]


def code_for(message: str) -> str | None:
    if message in CODES:
        return CODES[message]
    return next((code for pattern, code in PATTERNS if pattern.search(message)), None)
