# @no-keyboard: searching by enchantment is typing in the Buying field (search-and-filter.feature's @keyboard scenarios); the enchantments spelled out by keyboard are the item details', opened from the keyboard in trade-details.feature's @keyboard scenario, which reads the sword's
@no-keyboard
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

  # A level the sword's enchantment does not have: nothing matches, and the page says so
  @search @enchantments @error
  Scenario: A level must be the enchantment's own level
    When I search for "unbreaking i" in the want field
    Then I should see "No trades found" message

  @enchantments @trade-details
  Scenario: The item details write enchantments like the badge
    When I open the details of the enchanted diamond sword
    Then the details should list the enchantments "Sharpness V" and "Unbreaking III"

  # A touch screen shows no tooltip: the badge stays short, the details spell it out
  @enchantments @touch
  Scenario: On a touch screen a tap on the details spells out the enchantments the badge shortens
    When I search for "unbreaking iii" in the want field
    And I tap the bar under the menu
    Then the "Diamond Sword" trade should show the enchantments "Unbreaking III · Sharp V"
    When I tap the View details button of the "Diamond Sword" trade
    Then the details should list the enchantments "Sharpness V" and "Unbreaking III"
