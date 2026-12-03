package com.statesync.dto;

public record ApiError(String code, String message, String traceId) {}
