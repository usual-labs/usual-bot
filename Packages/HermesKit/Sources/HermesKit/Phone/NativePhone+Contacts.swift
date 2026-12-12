#if os(iOS)
    import Contacts
    import Foundation

    extension NativePhone {
        /// Up to 10 people matching a name, email address or phone number, with only the details
        /// shared and asked for. Off the main thread: Contacts reads its database as it searches.
        func searchContacts(_ arguments: [String: JSONValue], scope: PhoneScope) async -> PhoneResult {
            guard let query = arguments["query"]?.stringValue?.trimmingCharacters(in: .whitespaces), !query.isEmpty
            else { return .failed("A contacts search needs a name, email address or phone number.") }
            let asked = arguments["fields"]?.phoneItems?.compactMap(\.stringValue) ?? []
            let fields = asked.isEmpty ? scope.contactFields : asked.filter(scope.contactFields.contains)
            let limit = min(max(Int(arguments["limit"]?.phoneNumber ?? 5), 1), 10)
            return await Task.detached { Self.search(query, fields: fields, limit: limit) }.value
        }

        nonisolated static func search(_ query: String, fields: [String], limit: Int) -> PhoneResult {
            var keys: [any CNKeyDescriptor] = [
                CNContactFormatter.descriptorForRequiredKeys(for: .fullName),
                CNContactOrganizationNameKey as NSString,
            ]
            if fields.contains("phone") { keys.append(CNContactPhoneNumbersKey as NSString) }
            if fields.contains("email") { keys.append(CNContactEmailAddressesKey as NSString) }
            if fields.contains("birthday") { keys.append(CNContactBirthdayKey as NSString) }
            if fields.contains("address") { keys.append(CNContactPostalAddressesKey as NSString) }
            let predicate: NSPredicate
            if query.contains("@") {
                predicate = CNContact.predicateForContacts(matchingEmailAddress: query)
            } else if query.filter(\.isNumber).count >= 5, query.allSatisfy({ "0123456789+-(). ".contains($0) }) {
                predicate = CNContact.predicateForContacts(matching: CNPhoneNumber(stringValue: query))
            } else {
                predicate = CNContact.predicateForContacts(matchingName: query)
            }
            do {
                let found = try CNContactStore().unifiedContacts(matching: predicate, keysToFetch: keys)
                return .succeeded(["contacts": .array(found.prefix(limit).map { person(from: $0, fields: fields) })])
            } catch {
                return .failed("Contacts didn't search: \(error.localizedDescription)")
            }
        }

        nonisolated private static func person(from contact: CNContact, fields: [String]) -> JSONValue {
            var value: [String: JSONValue] = [
                "name": .string(CNContactFormatter.string(from: contact, style: .fullName) ?? "")
            ]
            if !contact.organizationName.isEmpty { value["organization"] = .string(contact.organizationName) }
            func labeled(_ label: String?, _ text: String) -> JSONValue {
                let name = label.map { CNLabeledValue<NSString>.localizedString(forLabel: $0) } ?? ""
                return ["label": .string(name), "value": .string(text)]
            }
            if fields.contains("phone") {
                value["phone"] = .array(contact.phoneNumbers.map { labeled($0.label, $0.value.stringValue) })
            }
            if fields.contains("email") {
                value["email"] = .array(contact.emailAddresses.map { labeled($0.label, $0.value as String) })
            }
            if fields.contains("birthday"), let birthday = contact.birthday, let month = birthday.month,
                let day = birthday.day
            {
                // No year when the card has none: "--MM-DD", as vCard writes it.
                value["birthday"] = .string(
                    PhoneTime.day(birthday) ?? String(format: "--%02d-%02d", month, day))
            }
            if fields.contains("address") {
                value["address"] = .array(
                    contact.postalAddresses.map {
                        labeled($0.label, CNPostalAddressFormatter.string(from: $0.value, style: .mailingAddress))
                    })
            }
            return .object(value)
        }
    }
#endif
