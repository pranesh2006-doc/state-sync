package com.statesync.web;

import org.springframework.http.HttpStatus;

public class ApiException extends RuntimeException {
    private final HttpStatus status;
    private final String code;
    private final Object body;

    public ApiException(HttpStatus status, String code, String message) {
        this(status, code, message, null);
    }

    public ApiException(HttpStatus status, String code, String message, Object body) {
        super(message);
        this.status = status;
        this.code = code;
        this.body = body;
    }

    public HttpStatus getStatus() { return status; }
    public String getCode() { return code; }
    public Object getBody() { return body; }
}
