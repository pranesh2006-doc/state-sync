package com.statesync.web;

import com.statesync.domain.User;
import com.statesync.dto.auth.AuthDtos;
import com.statesync.service.AuthService;
import com.statesync.service.CurrentUser;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api")
public class AuthController {
    private final AuthService authService;
    private final CurrentUser currentUser;

    public AuthController(AuthService authService, CurrentUser currentUser) {
        this.authService = authService;
        this.currentUser = currentUser;
    }

    @PostMapping("/auth/register")
    public AuthDtos.AuthResponse register(@Valid @RequestBody AuthDtos.RegisterRequest req,
                                          HttpServletRequest request, HttpServletResponse response) {
        return authService.register(req, request.getHeader("User-Agent"), response);
    }

    @PostMapping("/auth/login")
    public AuthDtos.AuthResponse login(@Valid @RequestBody AuthDtos.LoginRequest req,
                                       HttpServletRequest request, HttpServletResponse response) {
        return authService.login(req, request.getHeader("User-Agent"), response);
    }

    @PostMapping("/auth/refresh")
    public AuthDtos.AuthResponse refresh(HttpServletRequest request, HttpServletResponse response) {
        return authService.refresh(request, response);
    }

    @PostMapping("/auth/logout")
    public void logout(HttpServletRequest request, HttpServletResponse response) {
        authService.logout(request, response);
    }

    @GetMapping("/users/me")
    public AuthDtos.UserView me() {
        User u = currentUser.require();
        return new AuthDtos.UserView(u.getId(), u.getEmail(), u.getDisplayName());
    }
}
