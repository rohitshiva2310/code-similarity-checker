#include <iostream>
#include <string>
using namespace std;

struct Node { int val; Node* next; };

Node* reverseList(Node* head) {
    Node* prev = nullptr;
    while (head) {
        Node* nxt = head->next;
        head->next = prev;
        prev = head;
        head = nxt;
    }
    return prev;
}

int main() {
    string s;
    getline(cin, s);
    int vowels = 0;
    for (char c : s) {
        switch (tolower(c)) {
            case 'a': case 'e': case 'i': case 'o': case 'u': vowels++; break;
            default: break;
        }
    }
    printf("%d vowels\n", vowels);
    return 0;
}