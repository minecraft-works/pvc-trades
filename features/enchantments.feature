Feature: Search by enchantment
  As a player looking for enchanted gear
  I want to find items by their enchantments and see them in the list
  So that I don't have to open every item's details

  The mock data sells a Diamond Sword with Sharpness V and Unbreaking III.

  Background:
    Given the app is loaded with mock shop data

  @search @enchantments
  Scenario Outline: Find gear by an enchantment, alone or with its name
    When I search for "<query>" in the want field
    Then only trades offering sword should be displayed
    And the "Diamond Sword" trade should show the enchantments "<badge>"
    And "<marked>" should be marked in its enchantments
    And its enchantments tooltip should be "Enchantments: Sharpness V, Unbreaking III"

    Examples:
      | query               | badge                    | marked         |
      | unbreaking iii      | Unbreaking III · Sharp V | Unbreaking III |
      | sword sharpness 5   | Sharpness V · Unb III    | Sharpness V    |

  @search @enchantments
  Scenario: Enchantments show abbreviated without a search
    Then the "Diamond Sword" trade should show the enchantments "Sharp V · Unb III"

  @search @enchantments
  Scenario: A level must be the enchantment's own level
    When I search for "unbreaking i" in the want field
    Then I should see "No trades found" message

  @enchantments @trade-details
  Scenario: The item details write enchantments like the badge
    When I open the details of the enchanted diamond sword
    Then the details should list the enchantments "Sharpness V" and "Unbreaking III"
