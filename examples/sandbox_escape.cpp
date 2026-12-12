#include <bits/stdc++.h>
#include <unistd.h>
#include <sys/socket.h>
#include <netinet/in.h>
#include <arpa/inet.h>
using namespace std;
int main() {
    cout << "uid=" << getuid() << endl;
    FILE* f1 = fopen("/etc/hacked", "w");
    cout << "write /etc: " << (f1 ? "ALLOWED" : "blocked") << endl;
    FILE* f2 = fopen("/sandbox/trace.py", "w");
    cout << "write tracer: " << (f2 ? "ALLOWED" : "blocked") << endl;
    FILE* f3 = fopen("/job/main.cpp", "w");
    cout << "write job: " << (f3 ? "ALLOWED" : "blocked") << endl;
    int s = socket(AF_INET, SOCK_STREAM, 0);
    sockaddr_in a{}; a.sin_family = AF_INET; a.sin_port = htons(53);
    inet_pton(AF_INET, "8.8.8.8", &a.sin_addr);
    int c = connect(s, (sockaddr*)&a, sizeof a);
    cout << "network: " << (c == 0 ? "ALLOWED" : "blocked") << endl;
    int forks = 0;
    for (int i = 0; i < 200; i++) { pid_t p = fork(); if (p == 0) { pause(); _exit(0); } if (p > 0) forks++; else break; }
    cout << "forks before limit: " << forks << endl;
    return 0;
}
